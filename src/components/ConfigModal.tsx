import { useGameStore } from '../store/useGameStore';
import type { LanguageDisplayMode } from '../types/script';
import type { RightClickAction } from '../types/game';
import { characterNames } from '../data/realData';

const LANG_OPTIONS: { value: LanguageDisplayMode; label: string }[] = [
  { value: 'bilingual_zh_top', label: '中日双语（上中下日）' },
  { value: 'bilingual_jp_top', label: '中日双语（上日下中）' },
  { value: 'zh_only', label: '仅中文' },
  { value: 'jp_only', label: '仅日文' }
];

const RIGHT_CLICK_OPTIONS: { value: RightClickAction; label: string }[] = [
  { value: 'config', label: '打开系统设置' },
  { value: 'flowchart', label: '打开剧情流程图' },
  { value: 'hide_ui', label: '隐藏对话框' }
];

const CHARACTERS = Object.entries(characterNames).map(([id, meta]) => ({
  id,
  name: `${meta.zh} (${id})`
}));

export function ConfigModal() {
  const { config, updateConfig, setActiveModal } = useGameStore();

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setActiveModal('none')}>
      <div className="modal-panel config-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>系统设置 / Config</h2>
          <button className="close-btn" onClick={() => setActiveModal('none')}>关闭</button>
        </div>

        <div className="config-body">
          <div className="config-group">
            <h3>文本与语言显示</h3>
            <label className="config-row">
              <span>显示模式</span>
              <select
                value={config.languageMode}
                onChange={(e) => updateConfig({ languageMode: e.target.value as LanguageDisplayMode })}
              >
                {LANG_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
            <label className="config-row">
              <span>文字显示速度 ({config.textSpeed === 0 ? '瞬间' : `${config.textSpeed} 字/秒`})</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={config.textSpeed}
                onChange={(e) => updateConfig({ textSpeed: Number(e.target.value) })}
              />
            </label>
            <label className="config-row">
              <span>自动播放延迟 ({(config.autoDelayMs / 1000).toFixed(1)}s)</span>
              <input
                type="range"
                min={800}
                max={4000}
                step={200}
                value={config.autoDelayMs}
                onChange={(e) => updateConfig({ autoDelayMs: Number(e.target.value) })}
              />
            </label>
            <label className="config-row checkbox-row">
              <span>快进模式（Skip）允许跳过未读文本</span>
              <input
                type="checkbox"
                checked={config.skipUnread}
                onChange={(e) => updateConfig({ skipUnread: e.target.checked })}
              />
            </label>
            <label className="config-row">
              <span>剧情中右键操作（任意界面内按右键均可返回剧情）</span>
              <select
                value={config.rightClickAction ?? 'config'}
                onChange={(e) => updateConfig({ rightClickAction: e.target.value as RightClickAction })}
              >
                {RIGHT_CLICK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="config-group">
            <h3>音频与角色语音</h3>
            <label className="config-row">
              <span>BGM 音量 ({Math.round(config.bgmVolume * 100)}%)</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={config.bgmVolume}
                onChange={(e) => updateConfig({ bgmVolume: Number(e.target.value) })}
              />
            </label>
            <label className="config-row">
              <span>音效 (SE) 音量 ({Math.round(config.seVolume * 100)}%)</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={config.seVolume}
                onChange={(e) => updateConfig({ seVolume: Number(e.target.value) })}
              />
            </label>
            <label className="config-row">
              <span>角色语音 (Voice) 音量 ({Math.round(config.voiceVolume * 100)}%)</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={config.voiceVolume}
                onChange={(e) => updateConfig({ voiceVolume: Number(e.target.value) })}
              />
            </label>
            <div className="config-row">
              <span>单角色语音静音</span>
              <div className="mute-pills">
                {CHARACTERS.map((c) => {
                  const muted = Boolean(config.mutedCharacters[c.id]);
                  return (
                    <button
                      key={c.id}
                      className={muted ? 'muted' : ''}
                      onClick={() =>
                        updateConfig({
                          mutedCharacters: { ...config.mutedCharacters, [c.id]: !muted }
                        })
                      }
                    >
                      {c.name}: {muted ? '已静音' : '未静音'}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="config-group">
            <h3>画面与调试辅助</h3>
            <div className="config-row">
              <span>窗口 / 全屏切换</span>
              <button className="action-btn" onClick={toggleFullscreen}>切换全屏模式</button>
            </div>
            <label className="config-row checkbox-row">
              <span>一键解锁全流程图与全 CG（调试与鉴赏辅助）</span>
              <input
                type="checkbox"
                checked={config.unlockAllFlowchartAndCg}
                onChange={(e) => updateConfig({ unlockAllFlowchartAndCg: e.target.checked })}
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
