import { ApiError, client } from './client';

// A personal check-in code to hold up to the attendance kiosk (60 s, single use).
export interface CheckInPass {
  qr: string;
  expires_at: string;
  course_name: string;
  start_time: string;
}

// The class whose check-in is open now, and whether this person is checked in.
export interface CurrentCheckIn {
  open: boolean;
  course_name?: string;
  start_time?: string;
  checked_in: boolean;
  checked_in_at?: string | null;
}

const dataOf = <T,>(response: unknown, what: string): T => {
  if (typeof response !== 'object' || response === null || !('data' in response)) {
    throw new ApiError(`The API returned an invalid ${what} response.`);
  }
  return (response as { data: T }).data;
};

// Fails with code 'no_class', 'already' or 'no_face' when there is nothing to show.
export async function createCheckInPass(): Promise<CheckInPass> {
  return dataOf<CheckInPass>(await client.post('/api/attendance/pass', {}), 'check-in code');
}

export async function getCurrentCheckIn(): Promise<CurrentCheckIn> {
  return dataOf<CurrentCheckIn>(await client.get('/api/attendance/current'), 'check-in status');
}
