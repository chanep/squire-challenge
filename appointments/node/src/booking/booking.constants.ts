export const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const DEFAULT_AVAILABILITY_DAYS = 7;
export const MAX_AVAILABILITY_DAYS = 31;
export const MIN_SERIES_EVERY_WEEKS = 1;
export const MAX_SERIES_EVERY_WEEKS = 4;
export const MIN_SERIES_COUNT = 2;
export const MAX_SERIES_COUNT = 12;
export const BOOKING_LOCK_TX_OPTIONS = { maxWait: 15_000, timeout: 15_000 } as const;
