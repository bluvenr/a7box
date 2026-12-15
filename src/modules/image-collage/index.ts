/**
 * Image Collage Module Registration
 */

import { Images } from 'lucide-react'
import type { A7Module } from '../../core/types'

export const imageCollageModule: A7Module = {
  meta: {
    id: 'image-collage',
    name: 'Image Collage',
    nameI18n: 'modules.imageCollage.name',
    description: 'Combine images into grids or seamless strips — fully local',
    descriptionI18n: 'modules.imageCollage.description',
    icon: Images,
    category: 'image',
    tags: ['image', 'collage', 'stitch', 'grid', '拼接', '拼图', '长图', '合并'],
    version: '1.0.0',
    enabledByDefault: true,
  },

  commands: [
    {
      id: 'open',
      label: 'Image Collage',
      labelI18n: 'modules.imageCollage.commands.open',
      description: 'Combine images into grids or strips',
      descriptionI18n: 'modules.imageCollage.commands.openDesc',
      icon: Images,
      run: async (ctx) => {
        ctx.navigate('/image-collage')
      },
    },
  ],

  component: () => import('./ImageCollage'),
}