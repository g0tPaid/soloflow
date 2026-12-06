import {seal,open,meetingStart,validMeetUrl} from './google-calendar-crypto';
describe('Google Calendar safety helpers',()=>{
 it('encrypts tokens with tenant and user binding',()=>{
  const encrypted=seal('refresh-token','secret','org:user');
  expect(encrypted).not.toContain('refresh-token');
  expect(open(encrypted,'secret','org:user')).toBe('refresh-token');
  expect(()=>open(encrypted,'secret','other:user')).toThrow();
 });
 it('converts time zones and rejects invalid or ambiguous DST times',()=>{
  expect(meetingStart('2027-01-12T15:00','Asia/Shanghai').toISOString()).toBe('2027-01-12T07:00:00.000Z');
  expect(()=>meetingStart('2027-02-30T15:00','Asia/Shanghai')).toThrow();
  expect(()=>meetingStart('2027-11-07T01:30','America/New_York')).toThrow();
 });
 it('only accepts actual Meet URLs',()=>{
  expect(validMeetUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
  expect(validMeetUrl('https://meet.google.com.evil.test/abc-defg-hij')).toBe(false);
 });
});
