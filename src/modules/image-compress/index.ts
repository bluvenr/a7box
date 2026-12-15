/**
 * Image Compress Module Registration
 */

import { ImageDown } from 'lucide-react'
import type { A7Module } from '../../core/types'

export const imageCompressModule: A7Module = {
  meta: {
    id: 'image-compress',
    name: 'Image Compress',
    nameI18n: 'modules.imageCompress.name',
    description: 'Compress, resize and convert images with quality control',
    descriptionI18n: 'modules.imageCompress.description',
    icon: ImageDown,
    category: 'image',
    tags: ['image', 'compress', 'resize', 'convert', 'png', 'jpg', 'webp', '缩放', '尺寸', '宽高'],
    version: '1.0.0',
    enabledByDefault: true,
  },

  commands: [
    {
      id: 'open',
      label: 'Image Compress',
      labelI18n: 'modules.imageCompress.commands.open',
      description: 'Compress, resize and convert images',
      descriptionI18n: 'modules.imageCompress.commands.openDesc',
      icon: ImageDown,
      run: async (ctx) => {
        ctx.navigate('/image-compress')
      },
    },
  ],

  component: () => import('./ImageCompress'),
}
