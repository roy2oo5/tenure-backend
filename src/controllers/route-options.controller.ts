import { NextFunction, Request, Response } from 'express';
import { RouteOptionsService } from '../services/route-options.service';
import { AppError } from '../utils/app-error';

export class RouteOptionsController {
  public static async calculate(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(new AppError('You are not authenticated.', 401));
      const options = await RouteOptionsService.calculate(
        { latitude: req.body.originLatitude, longitude: req.body.originLongitude },
        { latitude: req.body.destinationLatitude, longitude: req.body.destinationLongitude },
      );
      res.status(200).json({ status: 'success', data: { options } });
    } catch (error) {
      next(error);
    }
  }
}
