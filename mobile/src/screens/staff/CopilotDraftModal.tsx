import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { apiData, apiRequest } from '@/api/http';
import { CopilotFeedback } from './CopilotFeedback';

type DraftType = 'mcq' | 'prompt' | 'outline';
type DraftResponse = { draft: unknown; raw?: string; aiDrafted: boolean; responseId?: string };
type SavedDraft = { id: number; topic: string; contentType: DraftType; content: string };

export function CopilotDraftModal() {
  const [visible, setVisible] = useState(false);
  const [topic, setTopic] = useState('');
  const [kind, setKind] = useState<DraftType>('mcq');
  const [draft, setDraft] = useState('');
  const [draftSource, setDraftSource] = useState<{ topic: string; contentType: DraftType } | null>(null);
  const [responseId, setResponseId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [savedDrafts, setSavedDrafts] = useState<SavedDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const loadDrafts = async () => {
    try { setSavedDrafts(await apiData<SavedDraft[]>('/copilot/drafts')); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load drafts.'); }
  };
  const saveDraft = async () => {
    if (!draft.trim()) { setError('There is no draft to save.'); return; }
    if (!draftSource || draftSource.topic !== topic.trim() || draftSource.contentType !== kind) {
      setError('Restore the draft’s original topic and content type, or generate a new draft.'); return;
    }
    setSaving(true); setError(''); setNotice('');
    try {
      await apiData<SavedDraft>('/copilot/drafts', { method: 'POST', body: { topic: topic.trim(), contentType: kind, content: draft } });
      setNotice('Saved as a private AI draft. It has not been published.');
      await loadDrafts();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save draft.'); }
    finally { setSaving(false); }
  };
  const generate = async () => {
    const requestedTopic = topic.trim(); const requestedKind = kind;
    if (requestedTopic.length < 10) { setError('Enter a topic of at least 10 characters.'); return; }
    setLoading(true); setError(''); setNotice('');
    try {
      const result = await apiData<DraftResponse>('/copilot/generate', { method: 'POST', body: { topic: requestedTopic, contentType: requestedKind } });
      if (!result.aiDrafted || (result.draft == null && !result.raw?.trim())) throw new Error('The server returned an empty draft.');
      setDraft(result.draft == null ? result.raw! : typeof result.draft === 'string' ? result.draft : JSON.stringify(result.draft, null, 2));
      setDraftSource({ topic: requestedTopic, contentType: requestedKind });
      setNotice('');
      setResponseId(result.responseId ?? null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to generate draft.'); }
    finally { setLoading(false); }
  };
  return <>
    <Pressable onPress={() => { setVisible(true); void loadDrafts(); }} accessibilityRole="button" style={styles.button}><Text style={styles.text}>Generate content with Copilot</Text></Pressable>
    <Modal visible={visible} animationType="slide" onRequestClose={() => setVisible(false)}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.title} accessibilityRole="header">AI content draft</Text>
        <Text style={styles.text}>Topic</Text>
        <TextInput value={topic} onChangeText={value => { setTopic(value); setNotice(''); }} editable={!loading && !saving} maxLength={300} accessibilityLabel="Topic" style={styles.input} />
        <Text style={styles.text}>Content type</Text>
        <View style={styles.row}>{(['mcq', 'prompt', 'outline'] as const).map((item) => <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: kind === item }} disabled={loading || saving} onPress={() => { setKind(item); setNotice(''); }} style={[styles.button, kind === item && styles.selected]}><Text style={styles.text}>{item.toUpperCase()}</Text></Pressable>)}</View>
        <Pressable onPress={() => void generate()} disabled={loading || saving} style={styles.button} accessibilityRole="button"><Text style={styles.text}>{draft ? 'Regenerate draft' : 'Generate draft'}</Text></Pressable>
        {loading ? <ActivityIndicator accessibilityLabel="Generating draft" /> : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {draft ? <><Text style={styles.text}>AI-generated draft - review and edit before use</Text><TextInput accessibilityLabel="Edit AI-generated draft" multiline value={draft} editable={!loading && !saving} onChangeText={value => { setDraft(value); setNotice(''); }} style={[styles.input, styles.editor]} /><Pressable onPress={() => void saveDraft()} disabled={loading || saving} accessibilityRole="button" style={styles.button}><Text style={styles.text}>{saving ? 'Saving...' : 'Save private draft'}</Text></Pressable></> : null}
        {draft && responseId ? <CopilotFeedback responseId={responseId} onSubmit={async feedback => { await apiRequest('/copilot/feedback', { method: 'POST', body: feedback }); }} /> : null}
        {notice ? <Text accessibilityLiveRegion="polite" style={styles.text}>{notice}</Text> : null}
        {savedDrafts.length ? <Text style={styles.text}>Your saved private drafts</Text> : null}
        {savedDrafts.map((item) => <Pressable key={item.id} accessibilityRole="button" disabled={loading || saving} style={styles.button} onPress={() => { setTopic(item.topic); setKind(item.contentType); setDraft(item.content); setDraftSource({ topic: item.topic, contentType: item.contentType }); setResponseId(null); setNotice('Loaded private AI draft.'); }}><Text style={styles.text}>{item.topic} ({item.contentType})</Text></Pressable>)}
        <Pressable onPress={() => setVisible(false)} accessibilityRole="button" style={styles.button}><Text style={styles.text}>Close</Text></Pressable>
      </ScrollView>
    </Modal>
  </>;
}
const styles = StyleSheet.create({ container: { padding: 24, gap: 14, backgroundColor: '#10172A', flexGrow: 1 }, title: { color: '#fff', fontSize: 22, fontWeight: '700' }, text: { color: '#fff' }, input: { color: '#fff', borderColor: '#8994ad', borderWidth: 1, borderRadius: 8, padding: 12 }, editor: { minHeight: 200, textAlignVertical: 'top' }, row: { flexDirection: 'row', gap: 8 }, button: { backgroundColor: '#344568', padding: 12, borderRadius: 8 }, selected: { backgroundColor: '#286a81' }, error: { color: '#ff8989' } });
