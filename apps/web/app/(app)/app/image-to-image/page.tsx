import { IMAGE_TOOL_KEYS } from '@mfaa/contracts';

import { ImageGenerationWorkbench } from '@/components/generate/image-generation-workbench';

export default function ImageToImagePage() {
  return <ImageGenerationWorkbench toolKey={IMAGE_TOOL_KEYS.IMAGE_TO_IMAGE} />;
}
