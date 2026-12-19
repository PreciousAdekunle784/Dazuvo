/** The units an external provider's price can be entered in. Shared by the Prices page (server) and its form (client). */
export const PRICE_UNITS = {
  input_per_mtok: 'Input, US$ per million tokens',
  output_per_mtok: 'Output, US$ per million tokens',
  per_image: 'US$ per image',
  per_audio_minute: 'US$ per minute of audio',
  per_mchars: 'US$ per million characters',
  per_video_second: 'US$ per second of video',
} as const;
export type PriceUnit = keyof typeof PRICE_UNITS;
export const PRICE_UNIT_KEYS = Object.keys(PRICE_UNITS) as PriceUnit[];
