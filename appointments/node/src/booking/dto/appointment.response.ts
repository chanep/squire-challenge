import { Appointment } from '../../generated/prisma/client';

export class AppointmentResponse {
  id: string;
  shopId: string;
  staffId: string;
  serviceId: string;
  seriesId: string | null;
  customerName: string;
  customerPhone: string;
  start: string;
  end: string;
  status: string;

  static from(appointment: Appointment): AppointmentResponse {
    return {
      id: appointment.id,
      shopId: appointment.shopId,
      staffId: appointment.staffId,
      serviceId: appointment.serviceId,
      seriesId: appointment.seriesId,
      customerName: appointment.customerName,
      customerPhone: appointment.customerPhone,
      start: appointment.startAt.toISOString(),
      end: appointment.endAt.toISOString(),
      status: appointment.status,
    };
  }
}
