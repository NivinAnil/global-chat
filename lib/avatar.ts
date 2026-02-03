/**
 * Generate initials from a name
 * Examples: "John Doe" → "JD", "Alice" → "A", "Mary Jane Watson" → "MJ"
 */
export function getInitials(name: string): string {
  if (!name || name.trim().length === 0) {
    return '?';
  }

  const words = name.trim().split(/\s+/);
  
  if (words.length === 1) {
    // Single word - return first letter
    return words[0][0].toUpperCase();
  }
  
  // Multiple words - return first letter of first and last word
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/**
 * Generate a consistent color for a user based on their name
 * Uses a simple hash function to ensure same name always gets same color
 */
export function getColorFromName(name: string): string {
  if (!name || name.trim().length === 0) {
    return '#6B7280'; // Default gray
  }

  // Simple hash function
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }

  // Generate a hue (0-360) from the hash
  const hue = Math.abs(hash) % 360;
  
  // Use a vibrant color palette with good contrast
  // Saturation: 70%, Lightness: 50% for good visibility
  return `hsl(${hue}, 70%, 50%)`;
}

/**
 * Get avatar data for a user
 */
export interface AvatarData {
  initials: string;
  color: string;
}

export function getAvatarData(name: string): AvatarData {
  return {
    initials: getInitials(name),
    color: getColorFromName(name),
  };
}
