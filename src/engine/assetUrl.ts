/**
 * 资源 URL 统一出口。
 * vite 的 base 是 './'（为了 Electron/file:// 打包），所以不能写死 '/assets/x.png'；
 * 统一拼 import.meta.env.BASE_URL，web 与打包后都能正确解析。
 */
export const assetUrl = (asset: string): string => `${import.meta.env.BASE_URL}assets/${asset}`;
