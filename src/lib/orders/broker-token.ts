import { prisma } from "@/lib/prisma";
import { sealToken } from "@/lib/crypto";
import { logger } from "@/lib/log";

/**
 * Persists a broker OAuth access token encrypted with AES-256-GCM.
 * Ciphertext parts only — plaintext never touches storage or logs.
 */
export async function persistUpstoxToken(
  userId: string,
  accessToken: string,
  expiresInDays: number
): Promise<void> {
  const sealed = sealToken(accessToken);
  await prisma.brokerConnection.upsert({
    where: { userId },
    create: {
      userId,
      broker: "UPSTOX",
      status: "CONNECTED",
      tokenCipher: sealed.cipher,
      tokenIv: sealed.iv,
      tokenTag: sealed.tag,
      expiresAt: new Date(Date.now() + expiresInDays * 86400000),
      scopes: "read_data,place_order",
      lastConnectedAt: new Date(),
    },
    update: {
      status: "CONNECTED",
      tokenCipher: sealed.cipher,
      tokenIv: sealed.iv,
      tokenTag: sealed.tag,
      expiresAt: new Date(Date.now() + expiresInDays * 86400000),
      lastConnectedAt: new Date(),
    },
  });
  logger.info("broker_token_stored", { userId, encrypted: true });
}
