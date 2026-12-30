import { IMAGE_TOOL_KEYS } from '@mfaa/contracts';

import { ImageGenerationWorkbench } from '@/components/generate/image-generation-workbench';

export default function TextToImagePage() {
  return <ImageGenerationWorkbench toolKey={IMAGE_TOOL_KEYS.TEXT_TO_IMAGE} />;
}
