import { AdminAuthGuard } from '../admin-auth/guards/admin-auth.guard';
import { AuthThrottlerGuard } from '../auth/guards/auth-throttler.guard';
import { AdminReservationsController } from './admin-reservations.controller';

describe('AdminReservationsController', () => {
  it('is protected by the throttler and admin JWT guard, in that order', () => {
    expect(
      Reflect.getMetadata('__guards__', AdminReservationsController),
    ).toEqual([AuthThrottlerGuard, AdminAuthGuard]);
  });

  it('passes the signed-in admin and the reservation id', () => {
    const service = { cancel: jest.fn() };
    void new AdminReservationsController(service as never).cancel('a1', 'r1');
    expect(service.cancel).toHaveBeenCalledWith('a1', 'r1');
  });
});
