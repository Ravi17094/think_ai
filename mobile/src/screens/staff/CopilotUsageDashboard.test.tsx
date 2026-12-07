import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { apiData } from '@/api/http';
import { CopilotUsageDashboard } from './CopilotUsageDashboard';
import { exportCopilotUsage } from './copilotUsageExport';
jest.mock('@/api/http', () => ({ apiData: jest.fn() }));
jest.mock('./copilotUsageExport', () => ({ exportCopilotUsage: jest.fn().mockResolvedValue(undefined) }));
test('shows an initial load error and lets the administrator retry', async () => {
  (apiData as jest.Mock).mockReset().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
    periodDays: 30, activeUsers: { day: 0, week: 0, month: 0 }, feedbackTrend: [], latencyTrend: [], completedResponses: [],
  });
  render(<CopilotUsageDashboard />);
  await waitFor(() => expect(screen.getByText('Could not load Copilot usage. Please try again.')).toBeTruthy());
  fireEvent.press(screen.getByText('Retry'));
  await waitFor(() => expect(screen.getByText('Active users: 0 in 24 hours · 0 in 7 days · 0 in 30 days')).toBeTruthy());
  expect(apiData).toHaveBeenCalledTimes(2);
});
test('displays recorded response counts and clearly labels their scope', async () => {
  (apiData as jest.Mock).mockResolvedValue({ periodDays: 30, activeUsers: { day: 1, week: 2, month: 3 }, feedbackTrend: [{ day: '2026-12-04', up: 2, down: 1, positivePercent: 66.67 }], latencyTrend: [{ day: '2026-12-04', feature: 'chat', measuredCount: 3, averageLatencyMs: 42 }], completedResponses: [{ feature: 'chat', count: 4, averageLatencyMs: 42, measuredLatencyCount: 3, promptTokens: 20, promptTokenSamples: 1, completionTokens: null, completionTokenSamples: 0 }] });
  render(<CopilotUsageDashboard />);
  await waitFor(() => expect(screen.getByText('chat: 4 responses in 30 days · 42 ms average (3 measured)')).toBeTruthy());
  expect(screen.getByText('Completed responses tracked since feedback was enabled.')).toBeTruthy();
  expect(screen.getByText('Reported or estimated tokens: 20 input (1 recorded) · output unavailable')).toBeTruthy();
  expect(screen.getByText('2026-12-04 · chat: 42 ms average (3 measured)')).toBeTruthy();
  expect(screen.getByText('2026-12-04: 66.67% positive · 2 helpful · 1 not helpful')).toBeTruthy();
  expect(screen.getByText('Active users: 1 in 24 hours · 2 in 7 days · 3 in 30 days')).toBeTruthy();
  fireEvent.press(screen.getByText('7 days'));
  await waitFor(() => expect(apiData).toHaveBeenCalledWith('/admin/copilot-analytics/usage-summary', { query: { days: 7 } }));
  fireEvent.press(screen.getByText('Export usage CSV'));
  await waitFor(() => expect(exportCopilotUsage).toHaveBeenCalledWith({ days: 7 }));
});
test('applies a custom UTC date range to the statistics', async () => {
  (apiData as jest.Mock).mockResolvedValue({ periodDays: 2, rangeFrom: '2026-12-01', rangeTo: '2026-12-02', activeUsers: { day: 0, week: 0, month: 0 }, latencyTrend: [], completedResponses: [] });
  render(<CopilotUsageDashboard />);
  await waitFor(() => expect(screen.getByText('Apply date range')).toBeTruthy());
  fireEvent.changeText(screen.getByLabelText('From date (YYYY-MM-DD UTC)'), '2026-12-01');
  fireEvent.changeText(screen.getByLabelText('To date (YYYY-MM-DD UTC)'), '2026-12-02');
  fireEvent.press(screen.getByText('Apply date range'));
  await waitFor(() => expect(apiData).toHaveBeenCalledWith('/admin/copilot-analytics/usage-summary', { query: { from: '2026-12-01', to: '2026-12-02' } }));
});

test('rejects impossible dates without requesting a new report', async () => {
  (apiData as jest.Mock).mockReset().mockResolvedValue({ periodDays: 30, activeUsers: { day: 0, week: 0, month: 0 }, latencyTrend: [], feedbackTrend: [], completedResponses: [] });
  render(<CopilotUsageDashboard />);
  await waitFor(() => expect(screen.getByText('Apply date range')).toBeTruthy());
  fireEvent.changeText(screen.getByLabelText('From date (YYYY-MM-DD UTC)'), '2026-02-30');
  fireEvent.changeText(screen.getByLabelText('To date (YYYY-MM-DD UTC)'), '2026-03-01');
  fireEvent.press(screen.getByText('Apply date range'));
  expect(screen.getByText('Enter valid dates in YYYY-MM-DD format.')).toBeTruthy();
  expect(apiData).toHaveBeenCalledTimes(1);
});
