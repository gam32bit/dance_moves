import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { uid } from '../db';
import { guard } from '../errors';
import { createMove } from '../hooks/useMoves';
import { addMoveWithClip, newClip } from '../hooks/useClips';
import { saveRecording } from '../unsaved';
import ClipRecorder from './ClipRecorder';
import Modal from './Modal';

export default function NewMoveDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();

  async function handleCapture(blob: Blob, source: 'recorded' | 'uploaded') {
    if (blob.size === 0) return;
    setSaving(true);
    const id = uid();
    const clip = newClip(id, blob, source, 'First idea');
    const saved = await saveRecording({
      what: `new move${name.trim() ? ` “${name.trim()}”` : ''}`,
      blob,
      save: () => addMoveWithClip(name, clip),
    });
    // If it wasn't saved, UnsavedRecordings has it, and there's no move to open yet.
    onClose();
    if (saved) navigate(`/move/${id}`);
  }

  async function createWithoutClip() {
    setSaving(true);
    const id = await guard('Create move', () => createMove(name));
    setSaving(false);
    if (!id) return;
    onClose();
    navigate(`/move/${id}`);
  }

  return (
    <Modal title="New move" onClose={onClose}>
      <label className="field">
        <span>Name</span>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Reverse turn"
        />
      </label>
      <p className="muted">Add a first clip of the idea, or skip and add one later.</p>
      <ClipRecorder onCapture={handleCapture} saving={saving} />
      <button className="btn btn-ghost" onClick={createWithoutClip} disabled={saving}>
        Create without a clip
      </button>
    </Modal>
  );
}
