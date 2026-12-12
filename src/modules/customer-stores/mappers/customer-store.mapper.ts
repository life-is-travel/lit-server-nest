import { Prisma } from '@prisma/client';
import { maskReviewAuthorDisplay } from '../../../common/transformers/mask-contact.util';
import {
  CustomerStoreResponseDto,
  StoreTranslationTextDto,
} from '../dto/customer-store.dto';
import {
  CustomerStoreDetailRecord,
  CustomerStoreListRecord,
} from '../services/customer-stores.select';

type CustomerStoreRecord = CustomerStoreListRecord | CustomerStoreDetailRecord;
type ReviewRecord = CustomerStoreRecord['reviews'][number];

export const toCustomerStoreResponse = (
  store: CustomerStoreRecord,
): CustomerStoreResponseDto => ({
  id: store.id,
  slug: store.slug,
  businessName: store.business_name,
  description: store.description,
  phoneNumber: store.store_phone_number ?? null,
  address: store.address,
  latitude: decimalToNumber(store.latitude),
  longitude: decimalToNumber(store.longitude),
  businessType: store.business_type ?? null,
  reviews: store.reviews.map(mapReviewForPublic),
  operatingHours: store.store_operating_hours
    ? (camelize(store.store_operating_hours) as Record<string, unknown>)
    : null,
  settings: store.store_settings
    ? (camelize(store.store_settings) as Record<string, unknown>)
    : null,
  reservationCount: store._count.reservations,
  translations: groupTranslations(store.store_translations),
});

const TRANSLATION_KEYS: Record<string, keyof StoreTranslationTextDto> = {
  business_name: 'businessName',
  description: 'description',
  address: 'address',
};

/** store_translations 행을 { en: { businessName, ... }, ja: ..., zh: ... }로 묶는다(F-028). */
const groupTranslations = (
  rows: CustomerStoreRecord['store_translations'],
): Record<string, StoreTranslationTextDto> => {
  const grouped: Record<string, StoreTranslationTextDto> = {};
  for (const row of rows) {
    const key = TRANSLATION_KEYS[row.field];
    if (!key) continue;
    (grouped[row.locale] ??= {})[key] = row.text;
  }
  return grouped;
};

const mapReviewForPublic = (review: ReviewRecord): Record<string, unknown> => {
  const mapped = camelize(review) as Record<string, unknown>;
  const reservation = mapped.reservations as
    | {
        customerPhone?: string | null;
        customerEmail?: string | null;
      }
    | null
    | undefined;

  mapped.customerName = maskReviewAuthorDisplay({
    phone: reservation?.customerPhone,
    email: reservation?.customerEmail,
    fallback: mapped.customerName as string,
  });
  delete mapped.reservations;
  // Public endpoint: guest customer_id embeds the raw phone/email (guest_<contact>_<ts>),
  // and reservation_id is a lookup key — neither belongs in an unauthenticated response.
  delete mapped.customerId;
  delete mapped.reservationId;
  return mapped;
};

const decimalToNumber = (value: Prisma.Decimal | null): number | null => {
  if (!value) {
    return null;
  }

  return value.toNumber();
};

const toCamel = (value: string): string =>
  value.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase());

const camelize = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(camelize);
  }

  if (value instanceof Date || value instanceof Prisma.Decimal) {
    return value;
  }

  if (value && typeof value === 'object') {
    return Object.entries(value).reduce<Record<string, unknown>>(
      (acc, [key, item]) => {
        acc[toCamel(key)] = camelize(item);
        return acc;
      },
      {},
    );
  }

  return value;
};
