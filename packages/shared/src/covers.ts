/** Capa do IGDB em 2x (528x748). */
export const igdbCoverUrl = (imageId: string, size: 'cover_big_2x' | 'cover_small_2x' = 'cover_big_2x') =>
  `https://images.igdb.com/igdb/image/upload/t_${size}/${imageId}.jpg`;

/**
 * Capa vertical da Steam, servida pela CDN sem chave. Apesar do nome, o arquivo
 * library_600x900.jpg vem em 300x450; o _2x é que tem 600x900. Nem todo jogo tem
 * capa vertical: quem mostra a imagem cai no card gerado se ela não carregar.
 */
export const steamCoverUrl = (appId: number | string, size: 'full' | 'small' = 'full') =>
  `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/${size === 'full' ? 'library_600x900_2x' : 'library_600x900'}.jpg`;
