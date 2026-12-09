import { FileText, Folder } from 'lucide-react'
import { getRemColorConfig, getRemIconOption } from '@/lib/remAppearance'
import { cn } from '@/lib/utils'
import type { Rem } from '@/types/domain'

interface RemIconProps {
  rem: Pick<Rem, 'type' | 'icon' | 'iconColor'>
  className?: string
  filledFolder?: boolean
}

export function RemIcon({
  rem,
  className,
  filledFolder = true,
}: RemIconProps) {
  const colorCfg = getRemColorConfig(rem.iconColor)

  if (rem.type === 'folder') {
    return (
      <Folder
        className={cn(
          colorCfg
            ? cn(colorCfg.iconClass, filledFolder && colorCfg.folderFillClass)
            : 'text-muted-foreground',
          className,
        )}
      />
    )
  }

  const IconComp = getRemIconOption(rem.icon)?.icon ?? FileText
  return (
    <IconComp
      className={cn(
        colorCfg ? colorCfg.iconClass : 'text-muted-foreground',
        className,
      )}
    />
  )
}
