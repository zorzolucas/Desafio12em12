/** Capa do IGDB em 2x (528x748). */
export const igdbCoverUrl = (imageId: string, size: 'cover_big_2x' | 'cover_small_2x' = 'cover_big_2x') =>
  `https://images.igdb.com/igdb/image/upload/t_${size}/${imageId}.jpg`;

/** Capa vertical 600x900 da Steam, servida pela CDN sem chave. */
export const steamCoverUrl = (appId: number | string) =>
  `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`;
