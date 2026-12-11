import { Injectable } from '@nestjs/common';
import { AppointmentSeries, AppointmentStatus, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AppointmentSeriesWithOccurrences } from '../booking.types';

@Injectable()
export class AppointmentSeriesRepository {
  constructor(private readonly prisma: PrismaService) {}

  createWithOccurrences(
    series: Prisma.AppointmentSeriesUncheckedCreateWithoutOccurrencesInput,
    occurrences: Prisma.AppointmentUncheckedCreateWithoutSeriesInput[],
    tx?: Prisma.TransactionClient,
  ): Promise<AppointmentSeriesWithOccurrences> {
    return (tx ?? this.prisma).appointmentSeries.create({
      data: {
        ...series,
        occurrences: { create: occurrences },
      },
      include: {
        occurrences: { orderBy: { startAt: 'asc' } },
      },
    });
  }

  findById(id: string): Promise<AppointmentSeries | null> {
    return this.prisma.appointmentSeries.findUnique({ where: { id } });
  }

  cancelOccurrencesFrom(seriesId: string, fromUtc: Date): Promise<AppointmentSeriesWithOccurrences> {
    return this.prisma.$transaction(async (tx) => {
      await tx.appointment.updateMany({
        where: {
          seriesId,
          status: AppointmentStatus.booked,
          startAt: { gte: fromUtc },
        },
        data: { status: AppointmentStatus.cancelled },
      });
      return tx.appointmentSeries.findUniqueOrThrow({
        where: { id: seriesId },
        include: { occurrences: { orderBy: { startAt: 'asc' } } },
      });
    });
  }
}
