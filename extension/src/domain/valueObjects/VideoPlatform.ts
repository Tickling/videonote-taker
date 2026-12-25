// Платформы: YouTube, Rutube, VK. Для продукта: youTube бесплатно, остальные — Pro.
export enum VideoPlatform {
  YOUTUBE = 'youtube',
  RUTUBE = 'rutube',
  VK_VIDEO = 'vk_video',
}

export const VIDEO_PLATFORMS: readonly VideoPlatform[] = [
  VideoPlatform.YOUTUBE,
  VideoPlatform.RUTUBE,
  VideoPlatform.VK_VIDEO,
];
