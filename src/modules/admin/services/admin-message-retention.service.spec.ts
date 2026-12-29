import { PrismaService } from '../../../common/database/prisma.service';
import { AdminMessageRetentionService } from './admin-message-retention.service';

describe('AdminMessageRetentionService', () => {
  it('blanks only bodies older than 90 days', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 3 });
    const service = new AdminMessageRetentionService({
      admin_messages: { updateMany },
    } as unknown as PrismaService);

    await expect(
      service.purgeExpired(new Date('2027-04-01T00:00:00Z')),
    ).resolves.toBe(3);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        created_at: { lt: new Date('2027-01-01T00:00:00Z') },
        body: { not: null },
      },
      data: { body: null },
    });
  });
});
