import { seedAi } from './helpers';

/** Every run starts from a known model registry (see seedAi). */
export default async function globalSetup() {
  await seedAi();
}
