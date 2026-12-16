import { useEffect, useRef } from 'react';
import { useGameStore } from '../store/useGameStore';

export function BacklogModal() {
  const { backlog, config, replayVoice, jumpToBacklog, setActiveModal } = useGameStore();
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, []);

  return (
    <div className="modal-backdrop" onClick={() => setActiveModal('none')}>
      <div className="modal-panel backlog-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>对话历史 / Backlog</h2>
          <button className="close-btn" onClick={() => setActiveModal('none')}>关闭</button>
        </div>

        <div ref={listRef} className="backlog-list">
          {backlog.length === 0 ? (
            <div className="empty-hint">暂无历史对话记录</div>
          ) : (
            backlog.map((entry) => (
              <div key={entry.id} className="backlog-item">
                <div className="backlog-meta">
                  <span className="backlog-speaker">
                    {entry.speaker_zh || entry.speaker_jp || '旁白'}
                  </span>
                  <div className="backlog-actions" style={{ display: 'flex', gap: '6px' }}>
                    {entry.voice && (
                      <button className="voice-btn" onClick={() => replayVoice(entry)}>
                        重放语音
                      </button>
                    )}
                    <button
                      className="voice-btn backlog-jump-btn"
                      onClick={() => jumpToBacklog(entry)}
                      title="跳转到此句对话"
                    >
                      跳转此处
                    </button>
                  </div>
                </div>
                {config.languageMode !== 'jp_only' && (
                  <p className="backlog-zh">{entry.text_zh}</p>
                )}
                {config.languageMode !== 'zh_only' && (
                  <p className="backlog-jp">{entry.text_jp}</p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
