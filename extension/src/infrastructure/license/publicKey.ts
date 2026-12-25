// Открытый ключ для проверки подписи лицензий (секретный — только у автора, в license-private-key.pem).
// Новая пара: node scripts/license.mjs keygen — тогда все выданные ключи перестанут работать.
export const LICENSE_PUBLIC_KEY: JsonWebKey = {"kty":"EC","crv":"P-256","x":"PDiTwXRKGSJ_qln2j9pEdPBg1nhyj-YmW70Fot-nMKg","y":"BtG-lx2ePfsqglS1Ze1uswcujXkMUID0TQRjl-SF-hk"};

/** Ключ для автотестов (секретный лежит в e2e/fixtures/test-license-key.pem). Только в сборке build:e2e. */
export const TEST_LICENSE_PUBLIC_KEY: JsonWebKey = {"kty":"EC","crv":"P-256","x":"jU0RHxsHaXUeM2TH5boiEfsXIlAt6gOYZ0tK8ubpacY","y":"5DRU325hpv62_rcPOsD62kxUVQaOvcsSZaShu3jIJVE"};
