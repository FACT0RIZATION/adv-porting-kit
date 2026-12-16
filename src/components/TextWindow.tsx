import { useEffect, useState } from 'react';
import type { LanguageDisplayMode, ScriptCommand } from '../types/script';
import { useGameStore } from '../store/useGameStore';

interface TextWindowProps {
  dialogue: Extract<ScriptCommand, { type: 'dialogue' }>;
}

const LANG_LABELS: Record<LanguageDisplayMode, string> = {
  bilingual_zh_top: '中/日',
  bilingual_jp_top: '日/中',
  zh_only: '仅中',
  jp_only: '仅日'
};

const LANG_ORDER: LanguageDisplayMode[] = ['bilingual_zh_top', 'bilingual_jp_top', 'zh_only', 'jp_only'];

export function TextWindow({ dialogue }: TextWindowProps) {
  const {
    config,
    isAuto,
    isSkip,
    advance,
    toggleAuto,
    toggleSkip,
    toggleUiHidden,
    setActiveModal,
    updateConfig,
    returnToTitle,
    isCurrentCommandRead
  } = useGameStore();

  const [revealedChars, setRevealedChars] = useState(0);

  const jpText = dialogue.text_jp?.trim() ?? '';
  const zhText = dialogue.text_zh?.trim() ?? '';

  const primaryText =
    config.languageMode === 'jp_only' || config.languageMode === 'bilingual_jp_top'
      ? jpText || zhText
      : zhText || jpText;
  const secondaryText =
    config.languageMode === 'bilingual_zh_top'
      ? jpText || null
      : config.languageMode === 'bilingual_jp_top'
        ? zhText || null
        : null;

  const maxLen = Math.max(primaryText.length, secondaryText?.length ?? 0);
  const isTypingComplete = isSkip || config.textSpeed === 0 || revealedChars >= maxLen;

  useEffect(() => {
    setRevealedChars(isSkip || config.textSpeed === 0 ? maxLen : 0);
  }, [dialogue.id, config.textSpeed, maxLen, isSkip]);

  useEffect(() => {
    if (isTypingComplete) return;
    const intervalMs = Math.max(12, Math.floor(1000 / config.textSpeed));
    const timer = window.setInterval(() => {
      setRevealedChars((prev) => Math.min(maxLen, prev + 1));
    }, intervalMs);
    return () => clearInterval(timer);
  }, [isTypingComplete, config.textSpeed, maxLen]);

  // Auto & Skip timers（把 dialogue.id 纳入依赖，避免「瞬间显示」下快进停摆；Skip 提速至 16ms/句）
  useEffect(() => {
    if (isSkip) {
      if (!config.skipUnread && !isCurrentCommandRead()) {
        // 遇到未读内容就结束 Skip
        toggleSkip();
        return;
      }
      const t = window.setTimeout(() => advance(), 16);
      return () => clearTimeout(t);
    }
    if (isAuto && isTypingComplete) {
      const t = window.setTimeout(() => advance(), config.autoDelayMs);
      return () => clearTimeout(t);
    }
  }, [dialogue.id, isSkip, isAuto, isTypingComplete, config.skipUnread, config.autoDelayMs, advance, isCurrentCommandRead, toggleSkip]);

  const handleBoxClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isTypingComplete) {
      setRevealedChars(maxLen);
    } else {
      advance();
    }
  };

  const cycleLanguage = (e: React.MouseEvent) => {
    e.stopPropagation();
    const idx = LANG_ORDER.indexOf(config.languageMode);
    const next = LANG_ORDER[(idx + 1) % LANG_ORDER.length];
    updateConfig({ languageMode: next });
  };

  const speakerName = (() => {
    if (!dialogue.speaker_zh && !dialogue.speaker_jp) return null;
    if (config.languageMode === 'jp_only') return dialogue.speaker_jp || dialogue.speaker_zh;
    if (config.languageMode === 'zh_only') return dialogue.speaker_zh || dialogue.speaker_jp;
    if (dialogue.speaker_jp && dialogue.speaker_zh && dialogue.speaker_jp !== dialogue.speaker_zh) {
      return config.languageMode === 'bilingual_jp_top'
        ? `${dialogue.speaker_jp} / ${dialogue.speaker_zh}`
        : `${dialogue.speaker_zh} / ${dialogue.speaker_jp}`;
    }
    return dialogue.speaker_zh || dialogue.speaker_jp;
  })();

  return (
    <div className="text-window-wrap" onClick={handleBoxClick}>
      {speakerName && <div className="speaker-plate">{speakerName}</div>}

      <div className="text-window-box">
        <div className="dialogue-lines">
          <p className="dialogue-primary">
            {primaryText.slice(0, revealedChars)}
            {isTypingComplete && <span className="next-caret">▼</span>}
          </p>
          {secondaryText && (
            <p className="dialogue-secondary">{secondaryText.slice(0, revealedChars)}</p>
          )}
        </div>

        <div className="quick-bar" onClick={(e) => e.stopPropagation()}>
          <button className={isAuto ? 'active' : ''} onClick={toggleAuto}>Auto</button>
          <button className={isSkip ? 'active' : ''} onClick={toggleSkip}>Skip</button>
          <button onClick={() => setActiveModal('backlog')}>Backlog</button>
          <button onClick={() => setActiveModal('save')}>Save</button>
          <button onClick={() => setActiveModal('load')}>Load</button>
          <button onClick={() => setActiveModal('flowchart')}>Flowchart</button>
          <button onClick={cycleLanguage} title="切换语言显示模式">
            {LANG_LABELS[config.languageMode]}
          </button>
          <button onClick={toggleUiHidden}>Hide</button>
          <button onClick={() => setActiveModal('config')}>Config</button>
          <button onClick={returnToTitle}>Title</button>
        </div>
      </div>
    </div>
  );
}
