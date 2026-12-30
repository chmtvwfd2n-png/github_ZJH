import type { ToolAvailability } from '@mfaa/contracts';

export type AvailabilityBadgeVariant = 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'destructive' | 'demo';

export function availabilityVariant(availability: ToolAvailability): AvailabilityBadgeVariant {
  switch (availability) {
    case 'available':
      return 'success';
    case 'planned':
      return 'secondary';
    case 'coming_soon':
      return 'outline';
    case 'gated':
      return 'warning';
  }
}
