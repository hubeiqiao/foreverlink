// Forever has no achievement panel. Addons before 0.4.66 still sent its hidden data, which the upload keeps accepting.
export const isAchievementSection = section =>
  typeof section === 'string' && (section === 'achievements' || section.startsWith('achievements.'))

export const achievementDetail = () => ({status: 'not_in_game', why: 'WoW Forever has no achievement system.',
  instead: {legacyChallenges: 'character with view detail and section legacyChallenges', statistics: 'character with view detail and section statistics'}})
