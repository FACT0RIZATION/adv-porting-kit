import { useState } from 'react';
import { useGameStore } from '../store/useGameStore';

interface SaveLoadModalProps {
  mode: 'save' | 'load';
  captureThumbnail: () => string;
}

const SLOTS_PER_PAGE = 6;
const TOTAL_PAGES = 3;

export function SaveLoadModal({ mode, captureThumbnail }: SaveLoadModalProps) {
  const { saves, saveToSlot, loadFromSlot, deleteSaveSlot, setActiveModal } = useGameStore();
  const [page, setPage] = useState(0);

  const slots = Array.from({ length: SLOTS_PER_PAGE }, (_, idx) => page * SLOTS_PER_PAGE + idx + 1);

  const handleSlotClick = (slotId: number) => {
    if (mode === 'save') {
      const thumb = captureThumbnail();
      saveToSlot(slotId, thumb);
    } else if (saves[slotId]) {
      loadFromSlot(slotId);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setActiveModal('none')}>
      <div className="modal-panel saveload-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{mode === 'save' ? '保存进度 / Save' : '读取进度 / Load'}</h2>
          <div className="page-tabs">
            {Array.from({ length: TOTAL_PAGES }, (_, p) => (
              <button
                key={p}
                className={page === p ? 'active' : ''}
                onClick={() => setPage(p)}
              >
                Page {p + 1}
              </button>
            ))}
          </div>
          <button className="close-btn" onClick={() => setActiveModal('none')}>关闭</button>
        </div>

        <div className="save-grid">
          {slots.map((slotId) => {
            const data = saves[slotId];
            return (
              <div
                key={slotId}
                className={`save-card ${data ? 'occupied' : 'empty'}`}
                onClick={() => handleSlotClick(slotId)}
              >
                <div className="save-thumb">
                  {data?.thumbnailDataUrl ? (
                    <img src={data.thumbnailDataUrl} alt={`Slot ${slotId}`} />
                  ) : (
                    <span>NO DATA</span>
                  )}
                </div>
                <div className="save-info">
                  <div className="save-slot-row">
                    <strong>Slot {String(slotId).padStart(2, '0')}</strong>
                    <span>{data ? data.savedAt : '---'}</span>
                  </div>
                  {data ? (
                    <>
                      <div className="save-title">{data.sceneTitle_zh}</div>
                      <div className="save-preview">{data.previewText_zh}</div>
                      <div className="save-preview-jp">{data.previewText_jp}</div>
                    </>
                  ) : (
                    <div className="save-empty-text">
                      {mode === 'save' ? '点击保存到此槽位' : '空存档位'}
                    </div>
                  )}
                </div>
                {data && (
                  <button
                    className="save-delete-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSaveSlot(slotId);
                    }}
                  >
                    删除
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
