import { AddressInfo, createServer, Server } from 'http';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findUser: vi.fn(),
  findAuthSession: vi.fn(),
  getAppStatus: vi.fn(),
}));

vi.mock('@/config/database', () => ({
  prisma: {
    user: { findUnique: mocks.findUser },
    authSession: { findUnique: mocks.findAuthSession },
  },
}));

vi.mock('@/services/maintenance.service', () => ({
  getAppStatus: mocks.getAppStatus,
}));

vi.mock('@/services/message-retention.service', () => ({
  scheduleMessageExpiration: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({
  sendPushNotification: vi.fn(),
}));

vi.mock('@/utils/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { env } from '@/config/env';
import { initWebSocket } from '@/services/websocket.service';

type PresenceMessage = {
  event?: string;
  userId?: number;
  onlineUserIds?: number[];
};

type ConnectedClient = {
  socket: WebSocket;
  messages: PresenceMessage[];
};

describe('global WebSocket presence', () => {
  let server: Server;
  let serverUrl: string;
  const clients: ConnectedClient[] = [];

  beforeEach(async () => {
    mocks.findUser.mockResolvedValue({ authVersion: 1, isActive: true });
    mocks.findAuthSession.mockImplementation(async ({ where }: { where: { id: string } }) => {
      const [userId, deviceId] = where.id.split(':');
      return {
        userId: Number(userId),
        deviceId,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      };
    });
    mocks.getAppStatus.mockResolvedValue({
      maintenanceMode: false,
      maintenanceMessage: '',
    });

    server = createServer();
    initWebSocket(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    serverUrl = `ws://127.0.0.1:${address.port}/ws`;
  });

  afterEach(async () => {
    await Promise.all(
      clients.map(
        ({ socket }) =>
          new Promise<void>((resolve) => {
            if (socket.readyState === WebSocket.CLOSED) {
              resolve();
              return;
            }
            socket.once('close', () => resolve());
            socket.close();
          }),
      ),
    );
    clients.length = 0;
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    vi.clearAllMocks();
  });

  it('broadcasts online/offline transitions and preserves multi-device presence', async () => {
    const firstUser = await connect(1, 'device-1');
    const firstUserSnapshot = await waitForMessage(
      firstUser,
      (message) => message.event === 'presence_snapshot',
    );
    expect(firstUserSnapshot.onlineUserIds).toContain(1);

    const secondUserFirstDevice = await connect(2, 'device-2a');
    const onlineEvent = await waitForMessage(
      firstUser,
      (message) => message.event === 'user_online' && message.userId === 2,
    );
    expect(onlineEvent.event).toBe('user_online');

    const secondUserSecondDevice = await connect(2, 'device-2b');
    const secondDeviceSnapshot = await waitForMessage(
      secondUserSecondDevice,
      (message) => message.event === 'presence_snapshot',
    );
    expect(secondDeviceSnapshot.onlineUserIds).toContain(2);

    await closeClient(secondUserFirstDevice);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(
      firstUser.messages.some(
        (message) => message.event === 'user_offline' && message.userId === 2,
      ),
    ).toBe(false);

    await closeClient(secondUserSecondDevice);
    const offlineEvent = await waitForMessage(
      firstUser,
      (message) => message.event === 'user_offline' && message.userId === 2,
    );
    expect(offlineEvent.event).toBe('user_offline');
  });

  async function connect(userId: number, deviceId: string): Promise<ConnectedClient> {
    const token = jwt.sign(
      {
        id: userId,
        sid: `${userId}:${deviceId}`,
        did: deviceId,
        authVersion: 1,
      },
      env.JWT_SECRET,
    );
    const socket = new WebSocket(`${serverUrl}?${new URLSearchParams({ token, deviceId })}`);
    const client: ConnectedClient = { socket, messages: [] };
    clients.push(client);
    socket.on('message', (message) => {
      client.messages.push(JSON.parse(message.toString()) as PresenceMessage);
    });
    await new Promise<void>((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    });
    return client;
  }

  function waitForMessage(
    client: ConnectedClient,
    matches: (message: PresenceMessage) => boolean,
  ): Promise<PresenceMessage> {
    const existing = client.messages.find(matches);
    if (existing) return Promise.resolve(existing);

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        client.socket.off('message', onMessage);
        reject(new Error('Timed out waiting for WebSocket presence event'));
      }, 2_000);
      const onMessage = (data: WebSocket.RawData) => {
        const message = JSON.parse(data.toString()) as PresenceMessage;
        if (!matches(message)) return;
        clearTimeout(timeout);
        client.socket.off('message', onMessage);
        resolve(message);
      };
      client.socket.on('message', onMessage);
    });
  }

  async function closeClient(client: ConnectedClient): Promise<void> {
    await new Promise<void>((resolve) => {
      if (client.socket.readyState === WebSocket.CLOSED) {
        resolve();
        return;
      }
      client.socket.once('close', () => resolve());
      client.socket.close();
    });
  }
});
