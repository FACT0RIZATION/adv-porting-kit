import { useMemo, useState } from 'react';
import { useGameStore } from '../store/useGameStore';
import { audioManager } from '../engine/audioManager';
import { assetUrl } from '../engine/assetUrl';
import { realGallery } from '../data/realData';

export function GalleryModal() {
  const { unlockedCgs, config, setActiveModal, unlockEverything } = useGameStore();
  const [tab, setTab] = useState<'cg' | 'bgm'>('cg');
  const [activeCg, setActiveCg] = useState<{ id: string; variantIdx: number } | null>(null);
  const [playingBgmId, setPlayingBgmId] = useState<string | null>(null);
  const [loopBgm, setLoopBgm] = useState(true);

  const isCgUnlocked = (id: string) =>
    Boolean(config.unlockAllFlowchartAndCg || unlockedCgs[id]);

  const activeEntry = useMemo(
    () => (activeCg ? realGallery.cgs.find((c) => c.id === activeCg.id) ?? null : null),
    [activeCg]
  );

  const unlockedCount = realGallery.cgs.filter((c) => isCgUnlocked(c.id)).length;

  const toggleBgm = (bgmId: string, asset: string) => {
    if (playingBgmId === bgmId) {
      audioManager.stopBgm();
      setPlayingBgmId(null);
    } else {
      audioManager.playBgm(asset);
      setPlayingBgmId(bgmId);
      audioManager.setBgmLoop(loopBgm);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setActiveModal('none')}>
      <div className="modal-panel gallery-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>鉴赏模式 / Extra</h2>
          <div className="page-tabs">
            <button className={tab === 'cg' ? 'active' : ''} onClick={() => setTab('cg')}>
              CG 鉴赏
            </button>
            <button className={tab === 'bgm' ? 'active' : ''} onClick={() => setTab('bgm')}>
              BGM 鉴赏
            </button>
          </div>
          <span className="flow-stats">
            CG {unlockedCount}/{realGallery.cgs.length}
          </span>
          {!config.unlockAllFlowchartAndCg && (
            <button className="mini-btn" onClick={unlockEverything}>
              解锁全部
            </button>
          )}
          <button className="close-btn" onClick={() => setActiveModal('none')}>
            关闭
          </button>
        </div>

        {tab === 'cg' ? (
          <div className="gallery-body">
            <div className="cg-grid">
              {realGallery.cgs.map((cg) => {
                const unlocked = isCgUnlocked(cg.id);
                return (
                  <div
                    key={cg.id}
                    className={`cg-card ${unlocked ? 'unlocked' : 'locked'}`}
                    onClick={() => unlocked && setActiveCg({ id: cg.id, variantIdx: 0 })}
                  >
                    <div className="cg-thumb-preview">
                      {unlocked ? (
                        <img src={assetUrl(cg.variants[0])} alt={cg.title} loading="lazy" />
                      ) : (
                        <span className="cg-locked-mark">LOCKED</span>
                      )}
                    </div>
                    <div className="cg-card-title">
                      {unlocked ? cg.title : '？？？'}
                      {unlocked && cg.variants.length > 1 && (
                        <span className="cg-variant-count">{cg.variants.length} 差分</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {activeEntry && activeCg && (
              <div
                className="cg-lightbox"
                onClick={() =>
                  setActiveCg((prev) =>
                    prev
                      ? {
                          ...prev,
                          variantIdx: (prev.variantIdx + 1) % (activeEntry.variants.length || 1)
                        }
                      : null
                  )
                }
              >
                <img
                  className="cg-lightbox-img"
                  src={assetUrl(activeEntry.variants[activeCg.variantIdx])}
                  alt={activeEntry.title}
                />
                <div className="cg-lightbox-bar">
                  <span>
                    {activeEntry.title} · 差分 {activeCg.variantIdx + 1}/
                    {activeEntry.variants.length}
                  </span>
                  <span className="cg-lightbox-hint">点击画面切换差分 · 右上角关闭</span>
                </div>
                <button
                  className="cg-lightbox-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveCg(null);
                  }}
                >
                  关闭
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="bgm-body">
            <div className="bgm-toolbar">
              <label>
                <input
                  type="checkbox"
                  checked={loopBgm}
                  onChange={(e) => {
                    setLoopBgm(e.target.checked);
                    audioManager.setBgmLoop(e.target.checked);
                  }}
                />{' '}
                单曲循环
              </label>
              <span className="bgm-note">共 {realGallery.bgm.length} 首 · 原版 .ogg 音源</span>
            </div>
            <div className="bgm-list">
              {realGallery.bgm.map((bgm) => {
                const isPlaying = playingBgmId === bgm.id;
                return (
                  <div key={bgm.id} className={`bgm-row ${isPlaying ? 'playing' : ''}`}>
                    <span className="bgm-name">{bgm.title}</span>
                    <span className="bgm-file">{bgm.asset}</span>
                    <button onClick={() => toggleBgm(bgm.id, bgm.asset)}>
                      {isPlaying ? '停止 / Stop' : '播放 / Play'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
