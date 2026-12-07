import { useCallback, useEffect, useState } from 'react';
import { ApiError, apiData } from '@/api/http';
import { AppButton } from '@/components/common/AppButton';
import { Card, Message } from '@/lms/ui';
import { CopilotFeedbackSummary, type FeedbackSummary } from './CopilotFeedbackSummary';

export function CopilotFeedbackDashboard() {
  const [summary, setSummary] = useState<FeedbackSummary | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setSummary(await apiData<FeedbackSummary>('/admin/copilot-analytics/feedback-summary')); }
    catch (cause) {
      setSummary(null);
      if (!(cause instanceof ApiError && cause.status === 404)) setError('Could not load Copilot feedback.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (summary) return <CopilotFeedbackSummary summary={summary} />;
  if (error) return <Card><Message text={error} error /><AppButton title="Retry feedback" onPress={load} /></Card>;
  return null;
}
