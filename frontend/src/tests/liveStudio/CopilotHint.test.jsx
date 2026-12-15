import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import api from '../../api/axios';
import CopilotHint from '../../components/copilot/CopilotHint';

vi.mock('../../api/axios', () => ({ default: { post: vi.fn() } }));
beforeEach(() => vi.clearAllMocks());

it('sends code context and shows the returned hint and remaining count', async () => {
  api.post.mockResolvedValue({ data: { data: { hint: 'Check the loop boundary.', hintsRemaining: 4 } } });
  render(<CopilotHint code="for (;;) {}" language="javascript" errorOutput="timeout" questionContext="Find the sum" sessionId="question-2" />);
  fireEvent.click(screen.getByRole('button', { name: 'Get AI hint' }));
  expect(await screen.findByText('Check the loop boundary.')).toBeInTheDocument();
  expect(screen.getByText('Hints remaining: 4')).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledWith('/copilot/hint', { codeSnippet: 'for (;;) {}', language: 'javascript', errorOutput: 'timeout', questionContext: 'Find the sum', sessionId: 'question-2' });
});

it('displays backend errors and does not invent a hint', async () => {
  api.post.mockRejectedValue({ response: { data: { message: 'Hint limit reached.' } } });
  render(<CopilotHint code="print(1)" language="python" />);
  fireEvent.click(screen.getByRole('button', { name: 'Get AI hint' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Hint limit reached.');
  expect(screen.queryByText('AI-generated hint:')).not.toBeInTheDocument();
});
