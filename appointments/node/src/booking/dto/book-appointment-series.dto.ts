import { IsInt, IsISO8601, IsNotEmpty, IsString, IsUUID, Max, Min } from 'class-validator';
import { MAX_SERIES_COUNT, MAX_SERIES_EVERY_WEEKS, MIN_SERIES_COUNT, MIN_SERIES_EVERY_WEEKS } from '../booking.constants';

export class BookAppointmentSeriesDto {
  @IsUUID()
  shopId: string;

  @IsUUID()
  serviceId: string;

  @IsUUID()
  staffId: string;

  /** ISO 8601 instant for the first occurrence, e.g. 2026-12-01T15:00:00.000Z */
  @IsISO8601({ strict: true })
  start: string;

  @IsInt()
  @Min(MIN_SERIES_EVERY_WEEKS)
  @Max(MAX_SERIES_EVERY_WEEKS)
  everyWeeks: number;

  @IsInt()
  @Min(MIN_SERIES_COUNT)
  @Max(MAX_SERIES_COUNT)
  count: number;

  @IsString()
  @IsNotEmpty()
  customerName: string;

  @IsString()
  @IsNotEmpty()
  customerPhone: string;
}
