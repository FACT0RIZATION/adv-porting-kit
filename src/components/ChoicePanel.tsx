import type { ChoiceOption, ScriptCommand } from '../types/script';
import { useGameStore } from '../store/useGameStore';

interface ChoicePanelProps {
  choice: Extract<ScriptCommand, { type: 'choice' }>;
}

export function ChoicePanel({ choice }: ChoicePanelProps) {
  const { config, flags, selectChoice } = useGameStore();

  const visibleOptions = choice.options.filter((opt) => {
    if (!opt.condition) return true;
    return flags[opt.condition.flag] === opt.condition.equals;
  });

  const getPrimaryLabel = (opt: ChoiceOption) =>
    config.languageMode === 'jp_only' || config.languageMode === 'bilingual_jp_top'
      ? opt.label_jp
      : opt.label_zh;

  const getSecondaryLabel = (opt: ChoiceOption) => {
    if (config.languageMode === 'bilingual_zh_top') return opt.label_jp;
    if (config.languageMode === 'bilingual_jp_top') return opt.label_zh;
    return null;
  };

  return (
    <div className="choice-overlay" onClick={(e) => e.stopPropagation()}>
      {(choice.prompt_zh || choice.prompt_jp) && (
        <div className="choice-prompt">
          {config.languageMode === 'jp_only' ? choice.prompt_jp : choice.prompt_zh}
        </div>
      )}
      <div className="choice-list">
        {visibleOptions.map((opt) => {
          const sec = getSecondaryLabel(opt);
          return (
            <button key={opt.id} className="choice-btn" onClick={() => selectChoice(opt)}>
              <span className="choice-main">{getPrimaryLabel(opt)}</span>
              {sec && <span className="choice-sub">{sec}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
