import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { addDays, addMinutes, LocalDate, toLocalDate, toLocalTime, wallClockToUtc } from '../common/time';
import { ShopsService } from '../shops/shops.service';
import { AppointmentRepository } from './repositories/appointment.repository';
import { AppointmentSeriesRepository } from './repositories/appointment-series.repository';
import { AvailabilityService } from './availability.service';
import { BookAppointmentSeriesDto } from './dto/book-appointment-series.dto';
import { CancelAppointmentSeriesDto } from './dto/cancel-appointment-series.dto';
import { AppointmentSeriesResponse } from './dto/appointment-series.response';

interface OccurrenceSlot {
  date: LocalDate;
  start: Date;
  end: Date;
}

@Injectable()
export class AppointmentSeriesService {
  constructor(
    private readonly appointments: AppointmentRepository,
    private readonly seriesRepo: AppointmentSeriesRepository,
    private readonly availability: AvailabilityService,
    private readonly shops: ShopsService,
  ) {}

  async book(dto: BookAppointmentSeriesDto): Promise<AppointmentSeriesResponse> {
    const shop = await this.shops.getShop(dto.shopId);
    const service = await this.shops.getService(shop.id, dto.serviceId);
    const [staff] = await this.shops.getStaffWithHours(shop.id, dto.staffId);

    const occurrences = this.buildOccurrences(new Date(dto.start), dto.everyWeeks, dto.count, service.durationMin, shop.timezone);
    const rangeStart = occurrences[0].start;
    const rangeEnd = occurrences[occurrences.length - 1].end;
    const timeOff = await this.shops.findTimeOff([staff.id], rangeStart, rangeEnd);

    const created = await this.appointments.runWithStaffLock(staff.id, async (tx) => {
      const booked = await this.appointments.findBookedOverlapping([staff.id], rangeStart, rangeEnd, tx);
      const busy = [...booked, ...timeOff].map((row) => ({ start: row.startAt, end: row.endAt }));
      const now = new Date();

      const conflicts: string[] = [];
      for (const occurrence of occurrences) {
        if (!this.availability.isSlotAvailable(shop, staff, service, occurrence.date, occurrence.start, busy, now)) {
          conflicts.push(occurrence.start.toISOString());
        }
      }
      if (conflicts.length > 0) {
        throw new ConflictException({ message: 'One or more occurrences are not available', conflicts });
      }

      return this.seriesRepo.createWithOccurrences(
        {
          shopId: shop.id,
          staffId: staff.id,
          serviceId: service.id,
          customerName: dto.customerName,
          customerPhone: dto.customerPhone,
          everyWeeks: dto.everyWeeks,
          count: dto.count,
        },
        occurrences.map((occurrence) => ({
          shopId: shop.id,
          staffId: staff.id,
          serviceId: service.id,
          customerName: dto.customerName,
          customerPhone: dto.customerPhone,
          startAt: occurrence.start,
          endAt: occurrence.end,
        })),
        tx,
      );
    });

    return AppointmentSeriesResponse.from(created);
  }

  async cancel(id: string, dto: CancelAppointmentSeriesDto): Promise<AppointmentSeriesResponse> {
    const series = await this.seriesRepo.findById(id);
    if (!series) {
      throw new NotFoundException('Appointment series not found');
    }
    const shop = await this.shops.getShop(series.shopId);
    const fromUtc = wallClockToUtc(dto.from, '00:00', shop.timezone);
    const updated = await this.seriesRepo.cancelOccurrencesFrom(id, fromUtc);
    return AppointmentSeriesResponse.from(updated);
  }

  /** Computes each occurrence at the same shop-local wall-clock time, honouring DST transitions. */
  private buildOccurrences(
    firstStart: Date,
    everyWeeks: number,
    count: number,
    durationMin: number,
    timezone: string,
  ): OccurrenceSlot[] {
    const firstDate = toLocalDate(firstStart, timezone);
    const firstLocalTime = toLocalTime(firstStart, timezone);
    const subMinuteMs = ((firstStart.getTime() % 60_000) + 60_000) % 60_000;

    const occurrences: OccurrenceSlot[] = [];
    for (let i = 0; i < count; i++) {
      const date = addDays(firstDate, i * everyWeeks * 7);
      const start = i === 0 ? firstStart : new Date(wallClockToUtc(date, firstLocalTime, timezone).getTime() + subMinuteMs);
      occurrences.push({ date, start, end: addMinutes(start, durationMin) });
    }
    return occurrences;
  }
}
