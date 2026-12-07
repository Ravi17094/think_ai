import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError, apiData } from '@/api/http';
import { CopilotFeedbackDashboard } from './CopilotFeedbackDashboard';

jest.mock('@/api/http', () => ({
  apiData: jest.fn(),
  ApiError: class extends Error { status: number; constructor(message: string, status: number) { super(message); this.status = status; } },
}));
const api = apiData as jest.Mock;
beforeEach(() => api.mockReset());
test('loads and displays aggregate feedback', async () => {
  api.mockResolvedValueOnce({ up: 3, down: 1, total: 4, positivePercent: 75 });
  render(<CopilotFeedbackDashboard />);
  await waitFor(() => expect(screen.getByText('75% positive')).toBeTruthy());
  expect(api).toHaveBeenCalledWith('/admin/copilot-analytics/feedback-summary');
});
test('does not show an error when feedback is disabled', async () => {
  api.mockRejectedValueOnce(new ApiError('Unavailable', 404));
  render(<CopilotFeedbackDashboard />);
  await waitFor(() => expect(api).toHaveBeenCalled());
  expect(screen.queryByText('Could not load Copilot feedback.')).toBeNull();
});
test('offers a retry after a server error', async () => {
  api.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ up: 0, down: 0, total: 0, positivePercent: null });
  render(<CopilotFeedbackDashboard />);
  await waitFor(() => expect(screen.getByText('Could not load Copilot feedback.')).toBeTruthy());
  fireEvent.press(screen.getByText('Retry feedback'));
  await waitFor(() => expect(screen.getByText('No feedback received yet.')).toBeTruthy());
});
