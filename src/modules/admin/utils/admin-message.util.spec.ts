import {
  fillText,
  formatMessageTime,
  resolveContact,
  toKoreanMobile,
} from './admin-message.util';

describe('admin-message.util', () => {
  it.each([
    ['01012345678', '01012345678'],
    ['010-1234-5678', '01012345678'],
    ['+82-010-1234-5678', '01012345678'],
    ['+82 10-1234-5678', '01012345678'],
    ['+81 90-1234-5678', null],
    ['+1 415 555 0100', null],
    ['0212345678', null],
    ['010123456789', null],
    ['guest@example.com', null],
    ['', null],
  ])('toKoreanMobile(%s) → %s', (input, expected) => {
    expect(toKoreanMobile(input)).toBe(expected);
  });

  it('uses sms for 010 numbers even when an email exists', () => {
    expect(
      resolveContact({
        customer_phone: '010-1234-5678',
        customer_email: 'guest@example.com',
      }),
    ).toEqual({ channel: 'sms', to: '01012345678' });
  });

  it('uses the email stored in customer_phone for foreign-language bookings', () => {
    expect(
      resolveContact({
        customer_phone: 'guest@example.com',
        customer_email: null,
      }),
    ).toEqual({ channel: 'email', to: 'guest@example.com' });
  });

  it('never texts a foreign number: email if present, otherwise nothing', () => {
    const phone = '+81 90-1234-5678';
    expect(
      resolveContact({ customer_phone: phone, customer_email: 'a@b.co' }),
    ).toEqual({ channel: 'email', to: 'a@b.co' });
    expect(
      resolveContact({ customer_phone: phone, customer_email: null }),
    ).toBeNull();
  });

  it('formats Korean time per locale, midnight as 00', () => {
    const date = new Date('2026-12-30T15:00:00Z');
    expect(formatMessageTime(date, 'ko')).toBe('12월 31일 00:00');
    expect(formatMessageTime(date, 'en')).toContain('Dec 31');
    expect(formatMessageTime(date, 'en')).toContain('00:00');
    expect(formatMessageTime(date, 'ja')).toContain('12月31日');
    expect(formatMessageTime(date, 'zh')).toContain('12月31日');
  });

  it('fills placeholders once, leaving braces in a guest name alone', () => {
    expect(
      fillText('{name}/{store}/{name}', {
        name: '{store}$&',
        store: 'S',
        start: '',
        end: '',
      }),
    ).toBe('{store}$&/S/{store}$&');
  });
});
