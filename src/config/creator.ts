import rewardQrImage from '../assets/reward-qr.png';

export interface CreatorLink {
  readonly label: string;
  readonly href: string;
  readonly description?: string;
}

export interface CreatorRewardConfig {
  readonly enabled: boolean;
  readonly qrImage: string;
  readonly caption: string;
  readonly hint: string;
}

export interface CreatorConfig {
  readonly authorSignature: string;
  readonly sharePublicUrl: string;
  readonly shareTagline: string;
  readonly aboutTitle: string;
  readonly story: readonly [string, string, string];
  readonly links: readonly CreatorLink[];
  readonly reward: CreatorRewardConfig;
}

export const CREATOR_CONFIG: CreatorConfig = {
  authorSignature: 'Made by Mao',
  sharePublicUrl: '',
  shareTagline: '十指盲打音游 · 免费纯本地 · 电脑浏览器打开即练',
  aboutTitle: '关于 KeyFall',
  story: [
    'KeyFall 想陪你熬过盲打最难的头两周：眼睛看屏幕，手指自己找键。',
    '下落键帽、同色同指和局尾渐隐，把枯燥的指法练习变成一局局短音游。',
    '它由 Mao 一人借助 AI 独立设计与打造，纯本地运行，不登录、不上传任何数据。',
  ],
  links: [
    {
      label: 'GitHub 开源',
      href: 'https://github.com/mao13811364454/keyfall',
      description: '查看 KeyFall 开源代码与更新说明',
    },
  ],
  reward: {
    enabled: true,
    qrImage: rewardQrImage,
    caption: '如果 KeyFall 帮到了你，可以请 Mao 喝杯咖啡',
    hint: '微信扫一扫 · 金额随意',
  },
};
