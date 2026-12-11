import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Appointment, AppointmentStatus, Service, Shop } from '../generated/prisma/client';
import { addMinutes, LocalDate, toLocalDate } from '../common/time';
import { ShopsService } from '../shops/shops.service';
import { StaffWithHours } from '../shops/shops.types';
import { AppointmentRepository } from './repositories/appointment.repository';
import { AvailabilityService } from './availability.service';
import { BookAppointmentDto } from './dto/book-appointment.dto';
import { AppointmentResponse } from './dto/appointment.response';

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly appointments: AppointmentRepository,
    private readonly availability: AvailabilityService,
    private readonly shops: ShopsService,
  ) {}

  async book(dto: BookAppointmentDto): Promise<AppointmentResponse> {
    const shop = await this.shops.getShop(dto.shopId);
    const service = await this.shops.getService(shop.id, dto.serviceId);
    const start = new Date(dto.start);
    const end = addMinutes(start, service.durationMin);
    const date = toLocalDate(start, shop.timezone);

    const candidates = dto.staffId
      ? await this.shops.getStaffWithHours(shop.id, dto.staffId)
      : await this.candidateStaff(shop, service, date, start);

    for (const staff of candidates) {
      const created = await this.tryBookForStaff(shop, staff, service, date, start, end, dto);
      if (created) {
        return AppointmentResponse.from(created);
      }
    }

    throw new ConflictException('This time is not available');
  }

  async cancel(id: string): Promise<AppointmentResponse> {
    const appointment = await this.appointments.findById(id);
    if (!appointment) {
      throw new NotFoundException('Appointment not found');
    }
    if (appointment.status === AppointmentStatus.cancelled) {
      return AppointmentResponse.from(appointment);
    }
    return AppointmentResponse.from(await this.appointments.updateStatus(id, AppointmentStatus.cancelled));
  }

  private async candidateStaff(shop: Shop, service: Service, date: LocalDate, start: Date): Promise<StaffWithHours[]> {
    const [day] = await this.availability.getAvailability(shop.id, { serviceId: service.id, date, days: 1 });
    const slot = day.slots.find((s) => s.start === start.toISOString());
    if (!slot || slot.staffIds.length === 0) {
      throw new ConflictException('This time is not available');
    }
    const allStaff = await this.shops.getStaffWithHours(shop.id);
    const byId = new Map(allStaff.map((staff) => [staff.id, staff]));
    return slot.staffIds.map((id) => byId.get(id)).filter((staff): staff is StaffWithHours => Boolean(staff));
  }

  private async tryBookForStaff(
    shop: Shop,
    staff: StaffWithHours,
    service: Service,
    date: LocalDate,
    start: Date,
    end: Date,
    dto: BookAppointmentDto,
  ): Promise<Appointment | null> {
    const timeOff = await this.shops.findTimeOff([staff.id], start, end);
    return this.appointments.runWithStaffLock(staff.id, async (tx) => {
      const booked = await this.appointments.findBookedOverlapping([staff.id], start, end, tx);
      const busy = [...booked, ...timeOff].map((row) => ({ start: row.startAt, end: row.endAt }));
      if (!this.availability.isSlotAvailable(shop, staff, service, date, start, busy, new Date())) {
        return null;
      }
      return this.appointments.create(
        {
          shopId: shop.id,
          staffId: staff.id,
          serviceId: service.id,
          customerName: dto.customerName,
          customerPhone: dto.customerPhone,
          startAt: start,
          endAt: end,
        },
        tx,
      );
    });
  }
}
