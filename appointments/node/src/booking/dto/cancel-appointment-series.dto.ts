import { Matches } from 'class-validator';
import { LOCAL_DATE_PATTERN } from '../booking.constants';

export class CancelAppointmentSeriesDto {
  /** Local date in the shop's time zone (YYYY-MM-DD); cancels occurrences on or after this date. */
  @Matches(LOCAL_DATE_PATTERN, { message: 'from must be YYYY-MM-DD' })
  from: string;
}
