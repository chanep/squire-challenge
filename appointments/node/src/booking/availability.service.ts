import { Injectable } from '@nestjs/common';
import { Service, Shop } from '../generated/prisma/client';
import { addDays, addMinutes, Interval, LocalDate, overlaps, wallClockToUtc } from '../common/time';
import { ShopsService } from '../shops/shops.service';
import { StaffWithHours } from '../shops/shops.types';
import { workingInterval } from '../shops/working-hours';
import { AppointmentRepository } from './repositories/appointment.repository';
import { AvailabilityQueryDto } from './dto/availability-query.dto';
import { DayAvailability } from './booking.types';

@Injectable()
export class AvailabilityService {
  constructor(
    private readonly shops: ShopsService,
    private readonly appointments: AppointmentRepository,
  ) {}

  async getAvailability(shopId: string, query: AvailabilityQueryDto): Promise<DayAvailability[]> {
    const shop = await this.shops.getShop(shopId);
    const service = await this.shops.getService(shop.id, query.serviceId);
    const staffList = await this.shops.getStaffWithHours(shop.id, query.staffId);
    const staffIds = staffList.map((staff) => staff.id);

    const busyByStaff = new Map<string, Interval[]>();
    if (staffIds.length > 0) {
      const windowStart = wallClockToUtc(query.date, '00:00', shop.timezone);
      const windowEnd = wallClockToUtc(addDays(query.date, query.days), '00:00', shop.timezone);
      const [appointments, timeOff] = await Promise.all([
        this.appointments.findBookedOverlapping(staffIds, windowStart, windowEnd),
        this.shops.findTimeOff(staffIds, windowStart, windowEnd),
      ]);
      for (const row of [...appointments, ...timeOff]) {
        const list = busyByStaff.get(row.staffId) ?? [];
        list.push({ start: row.startAt, end: row.endAt });
        busyByStaff.set(row.staffId, list);
      }
    }

    const now = new Date();
    const days: DayAvailability[] = [];
    for (let i = 0; i < query.days; i++) {
      const date = addDays(query.date, i);
      const staffIdsByStart = new Map<string, string[]>();
      for (const staff of staffList) {
        const busy = busyByStaff.get(staff.id) ?? [];
        for (const start of this.computeFreeStarts(shop, staff, service, date, busy, now)) {
          const key = start.toISOString();
          staffIdsByStart.set(key, [...(staffIdsByStart.get(key) ?? []), staff.id]);
        }
      }
      const slots = [...staffIdsByStart.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([start, staffIds]) => ({ start, staffIds }));
      days.push({ date, slots });
    }
    return days;
  }

  /** Start times on `date` where `staff` can take `service`, stepping by the shop's slot interval. */
  async freeStarts(shop: Shop, staff: StaffWithHours, service: Service, date: LocalDate, now: Date): Promise<Date[]> {
    const working = workingInterval(staff, date, shop.timezone);
    if (!working) {
      return [];
    }
    const [appointments, timeOff] = await Promise.all([
      this.appointments.findBookedOverlapping([staff.id], working.start, working.end),
      this.shops.findTimeOff([staff.id], working.start, working.end),
    ]);
    const busy = [...appointments, ...timeOff].map((row) => ({ start: row.startAt, end: row.endAt }));
    return this.computeFreeStarts(shop, staff, service, date, busy, now);
  }

  /** Pure check: whether `start` is a valid, conflict-free slot for `staff` on `date`. */
  isSlotAvailable(
    shop: Shop,
    staff: StaffWithHours,
    service: Service,
    date: LocalDate,
    start: Date,
    busy: Interval[],
    now: Date,
  ): boolean {
    if (start < now) {
      return false;
    }
    const working = workingInterval(staff, date, shop.timezone);
    if (!working) {
      return false;
    }
    const end = addMinutes(start, service.durationMin);
    if (start < working.start || end > working.end) {
      return false;
    }
    const offsetMs = start.getTime() - working.start.getTime();
    if (offsetMs % (shop.slotIntervalMin * 60_000) !== 0) {
      return false;
    }
    const candidate = { start, end };
    return !busy.some((interval) => overlaps(candidate, interval));
  }

  private computeFreeStarts(
    shop: Shop,
    staff: StaffWithHours,
    service: Service,
    date: LocalDate,
    busy: Interval[],
    now: Date,
  ): Date[] {
    const working = workingInterval(staff, date, shop.timezone);
    if (!working) {
      return [];
    }
    const dayBusy = busy.filter((interval) => overlaps(working, interval));
    const starts: Date[] = [];
    for (let start = working.start; addMinutes(start, service.durationMin) <= working.end; start = addMinutes(start, shop.slotIntervalMin)) {
      const candidate = { start, end: addMinutes(start, service.durationMin) };
      if (start >= now && !dayBusy.some((interval) => overlaps(candidate, interval))) {
        starts.push(start);
      }
    }
    return starts;
  }
}
