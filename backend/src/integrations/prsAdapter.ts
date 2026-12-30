export interface TrainScheduleInfo {
  trainNo: string;
  trainName: string;
  sourceCode: string;
  destinationCode: string;
  departureIso: string;
  arrivalIso: string;
}

export interface PnrValidationRequest {
  pnr: string;
  trainNo: string;
  journeyDate: string; // YYYY-MM-DD
}

export interface PnrValidationResult {
  valid: boolean;
  mode: 'PRS' | 'UTS' | 'STANDALONE';
  pnr: string;
  status?: 'CONFIRMED' | 'RAC' | 'WAITLIST' | 'CANCELLED' | 'UNKNOWN';
  message: string;
}

/**
 * Adapter interface for future IRCTC / PRS / UTS train schedule and PNR validation.
 */
export interface RailwayBookingAdapter {
  readonly adapterName: string;
  validatePnr(request: PnrValidationRequest): Promise<PnrValidationResult>;
  getTrainSchedule(trainNo: string, journeyDate: string): Promise<TrainScheduleInfo | null>;
}

/**
 * Default standalone stub used when no external PRS/UTS integration is configured.
 */
export class StandalonePrsAdapter implements RailwayBookingAdapter {
  readonly adapterName = 'standalone';

  async validatePnr(request: PnrValidationRequest): Promise<PnrValidationResult> {
    return {
      valid: true,
      mode: 'STANDALONE',
      pnr: request.pnr,
      status: 'UNKNOWN',
      message: 'Standalone mode: external PRS/UTS validation not configured',
    };
  }

  async getTrainSchedule(_trainNo: string, _journeyDate: string): Promise<TrainScheduleInfo | null> {
    return null;
  }
}
