import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { CopilotConfigForm, type CopilotConfig } from './CopilotConfigForm';

const initial: CopilotConfig = { rateLimits: { free: 20, premium: 100 }, dailyTokenBudget: 100000, enabledContentTypes: ['chat', 'hint'], model: 'model-a', cacheTtlSeconds: 3600 };

test('shows current configuration and enabled features', () => {
  render(<CopilotConfigForm initial={initial} onSave={jest.fn()} />);
  expect(screen.getByLabelText('Free requests per minute').props.value).toBe('20');
  expect(screen.getByLabelText('Enable chat').props.value).toBe(true);
  expect(screen.getByLabelText('Enable generate').props.value).toBe(false);
});
test('initial setup starts with empty fields and does not silently choose a budget', () => {
  const save = jest.fn();
  render(<CopilotConfigForm initial={null} onSave={save} />);
  expect(screen.getByLabelText('Daily token budget').props.value).toBe('');
  expect(screen.getByLabelText('Enable chat').props.value).toBe(false);
  fireEvent.press(screen.getByText('Save settings'));
  expect(save).not.toHaveBeenCalled();
});
test('saves edited values and feature choices', async () => {
  const save = jest.fn().mockResolvedValue(undefined);
  render(<CopilotConfigForm initial={initial} onSave={save} />);
  fireEvent.changeText(screen.getByLabelText('Daily token budget'), '12345');
  fireEvent(screen.getByLabelText('Enable generate'), 'valueChange', true);
  fireEvent.press(screen.getByText('Save settings'));
  await waitFor(() => expect(save).toHaveBeenCalledWith({ ...initial, dailyTokenBudget: 12345, enabledContentTypes: ['chat', 'hint', 'generate'] }));
  expect(screen.getByText('Settings saved. Activation status is shown by the server.')).toBeTruthy();
});
test.each([
  ['Free requests per minute', '0'],
  ['Premium requests per minute', '1.5'],
  ['Daily token budget', '-1'],
  ['Cache duration in seconds', '604801'],
  ['Model', '   '],
])('rejects invalid %s', async (label, value) => {
  const save = jest.fn(); render(<CopilotConfigForm initial={initial} onSave={save} />);
  fireEvent.changeText(screen.getByLabelText(label), value);
  fireEvent.press(screen.getByText('Save settings'));
  expect(screen.getByText(/Enter valid positive limits/)).toBeTruthy(); expect(save).not.toHaveBeenCalled();
});
test('reports save failures without claiming success', async () => {
  render(<CopilotConfigForm initial={initial} onSave={jest.fn().mockRejectedValue(new Error('offline'))} />);
  fireEvent.press(screen.getByText('Save settings'));
  await waitFor(() => expect(screen.getByText('Could not save settings. Please try again.')).toBeTruthy());
  expect(screen.queryByText(/Settings saved/)).toBeNull();
});
