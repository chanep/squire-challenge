import { Module } from '@nestjs/common';
import { ShopsModule } from '../shops/shops.module';
import { AppointmentRepository } from './repositories/appointment.repository';
import { AppointmentSeriesRepository } from './repositories/appointment-series.repository';
import { AppointmentsService } from './appointments.service';
import { AppointmentSeriesService } from './appointment-series.service';
import { AvailabilityService } from './availability.service';
import { ScheduleService } from './schedule.service';
import { BookingController } from './booking.controller';

@Module({
  imports: [ShopsModule],
  controllers: [BookingController],
  providers: [
    AppointmentRepository,
    AppointmentSeriesRepository,
    AppointmentsService,
    AppointmentSeriesService,
    AvailabilityService,
    ScheduleService,
  ],
})
export class BookingModule {}
