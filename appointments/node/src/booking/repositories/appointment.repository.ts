import { Injectable } from '@nestjs/common';
import { Appointment, AppointmentStatus, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BOOKING_LOCK_TX_OPTIONS } from '../booking.constants';
import { AppointmentWithService } from '../booking.types';

@Injectable()
export class AppointmentRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Serializes booking writes for a single staff member by locking their row FOR UPDATE. */
  runWithStaffLock<T>(staffId: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM staff WHERE id = ${staffId}::uuid FOR UPDATE`;
      return work(tx);
    }, BOOKING_LOCK_TX_OPTIONS);
  }

  create(data: Prisma.AppointmentUncheckedCreateInput, tx?: Prisma.TransactionClient): Promise<Appointment> {
    return (tx ?? this.prisma).appointment.create({ data });
  }

  findById(id: string): Promise<Appointment | null> {
    return this.prisma.appointment.findUnique({ where: { id } });
  }

  updateStatus(id: string, status: AppointmentStatus): Promise<Appointment> {
    return this.prisma.appointment.update({ where: { id }, data: { status } });
  }

  /** Booked appointments of these staff members that overlap [from, to). */
  findBookedOverlapping(staffIds: string[], from: Date, to: Date, tx?: Prisma.TransactionClient): Promise<Appointment[]> {
    return (tx ?? this.prisma).appointment.findMany({
      where: { staffId: { in: staffIds }, status: AppointmentStatus.booked, startAt: { lt: to }, endAt: { gt: from } },
    });
  }

  /** Appointments in any status that overlap [from, to), with the service name. */
  findWithServiceOverlapping(staffIds: string[], from: Date, to: Date): Promise<AppointmentWithService[]> {
    return this.prisma.appointment.findMany({
      where: { staffId: { in: staffIds }, startAt: { lt: to }, endAt: { gt: from } },
      include: { service: { select: { name: true } } },
      orderBy: { startAt: 'asc' },
    });
  }
}
