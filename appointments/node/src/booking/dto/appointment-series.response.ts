import { AppointmentSeriesWithOccurrences } from '../booking.types';
import { AppointmentResponse } from './appointment.response';

export class AppointmentSeriesResponse {
  id: string;
  shopId: string;
  staffId: string;
  serviceId: string;
  customerName: string;
  customerPhone: string;
  everyWeeks: number;
  count: number;
  occurrences: AppointmentResponse[];

  static from(series: AppointmentSeriesWithOccurrences): AppointmentSeriesResponse {
    return {
      id: series.id,
      shopId: series.shopId,
      staffId: series.staffId,
      serviceId: series.serviceId,
      customerName: series.customerName,
      customerPhone: series.customerPhone,
      everyWeeks: series.everyWeeks,
      count: series.count,
      occurrences: series.occurrences.map((occurrence) => AppointmentResponse.from(occurrence)),
    };
  }
}
