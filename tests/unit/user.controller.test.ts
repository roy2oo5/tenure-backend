import { NextFunction, Request, Response } from 'express';
import { UserController } from '@/controllers/user.controller';
import { UserService } from '@/services/user.service';
import { AppError } from '@/utils/app-error';

vi.mock('@/services/user.service', () => ({
  UserService: {
    deleteOwnAccount: vi.fn(),
  },
}));

vi.mock('@/services/session.service', () => ({ SessionService: {} }));
vi.mock('@/services/auth-session.service', () => ({ AuthSessionService: {} }));

function response() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

describe('UserController.deleteMe', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('blocks deletion when Incoming or Sent contains an active request', async () => {
    vi.mocked(UserService.deleteOwnAccount).mockRejectedValue(
      new AppError(
        'Resolve or complete all pending requests in Incoming Requests and Sent Requests before deleting your account.',
        409,
      ),
    );
    const req = { user: { id: 7 } } as unknown as Request;
    const res = response();
    const next = vi.fn() as unknown as NextFunction;

    await UserController.deleteMe(req, res, next);

    expect(UserService.deleteOwnAccount).toHaveBeenCalledWith(7);
    expect(next).toHaveBeenCalledOnce();
    const error = vi.mocked(next).mock.calls[0][0] as AppError;
    expect(error.statusCode).toBe(409);
    expect(error.message).toContain('Incoming Requests and Sent Requests');
  });

  it('allows deletion when both active request sections are empty', async () => {
    vi.mocked(UserService.deleteOwnAccount).mockResolvedValue(undefined);
    const req = { user: { id: 7 } } as unknown as Request;
    const res = response();
    const next = vi.fn() as unknown as NextFunction;

    await UserController.deleteMe(req, res, next);

    expect(UserService.deleteOwnAccount).toHaveBeenCalledWith(7);
    expect(res.status).toHaveBeenCalledWith(204);
    expect(next).not.toHaveBeenCalled();
  });
});
