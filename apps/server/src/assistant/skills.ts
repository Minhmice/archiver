import type { SkillId } from '@archiver/contracts';

export interface SkillManifestEntry {
  id: SkillId;
  name: string;
  vietnameseName: string;
  description: string;
  referencePath: string;
}

export function skillManifest(): SkillManifestEntry[] {
  return [
    {
      id: 'anh',
      name: 'Main Router',
      vietnameseName: 'Ảnh',
      description: 'Main entry point, skill routing, and task context reading',
      referencePath: 'skills/anh/reference/dinh-tuyen.md',
    },
    {
      id: 'y',
      name: 'Brief & Plan',
      vietnameseName: 'Ý',
      description: 'Brief clarification, contextual options, must-keep vs flexible constraints, plan drafting',
      referencePath: 'skills/anh/reference/y.md',
    },
    {
      id: 'soi',
      name: 'Image Inspection',
      vietnameseName: 'Soi',
      description: 'Pixel-level image analysis with evidence, observations vs inference',
      referencePath: 'skills/anh/reference/soi.md',
    },
    {
      id: 'noi',
      name: 'Workflow & Graph',
      vietnameseName: 'Nối',
      description: 'Workflow nodes, typed links, branches and snapshots',
      referencePath: 'skills/anh/reference/noi.md',
    },
    {
      id: 'tao',
      name: 'Image Generation',
      vietnameseName: 'Tạo',
      description: 'Image request preparation, 9Router job execution and preview recording',
      referencePath: 'skills/anh/reference/tao.md',
    },
    {
      id: 'so',
      name: 'Comparison & Next Steps',
      vietnameseName: 'So',
      description: 'Version comparison against approved brief and next-step recommendations',
      referencePath: 'skills/anh/reference/so.md',
    },
  ];
}
