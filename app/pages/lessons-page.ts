// Lessons: the course by module with each lesson's saved status, and the lesson player at #/lessons/<id>. Lessons need no engine.

import { MODULES } from '../../scripts/lessons/lesson-schema.js';
import { loadLessons } from '../content/content-data.js';
import { renderLessonPlayer } from '../lessons/lesson-player-view.js';
import { courseOrder, lessonStatus, MODULE_LABEL, nextLesson, type LessonStatus } from '../lessons/lesson-steps.js';
import { routeHash, type Page } from '../router.js';
import { listLessonProgress } from '../storage/database.js';
import type { LessonProgress } from '../storage/storage-schema.js';
import { h } from '../ui/dom.js';

const STATUS_LABEL: Readonly<Record<LessonStatus, string>> = { new: 'Chưa học', 'in-progress': 'Đang học', done: 'Đã xong' };

async function progressById(): Promise<Map<string, LessonProgress>> {
  return new Map((await listLessonProgress()).map((p) => [p.lessonId, p]));
}

export const lessonsPage: Page = {
  route: 'lessons',
  title: 'Bài học',
  nav: { label: 'Bài học', icon: '✎', order: 30 },
  async render(root, { params, signal }) {
    const [lessons, progress] = await Promise.all([loadLessons(), progressById()]);
    if (signal.aborted) return; // the lesson player saves progress as soon as it opens
    const ordered = courseOrder(lessons);
    const id = params[0];
    if (id) {
      const index = ordered.findIndex((l) => l.id === id);
      const lesson = ordered[index];
      if (!lesson) {
        root.append(h('section', { class: 'card' }, h('p', {}, 'Không tìm thấy bài học này.'), h('a', { class: 'button', href: routeHash('lessons') }, 'Về danh sách')));
        return;
      }
      renderLessonPlayer(root, lesson, progress.get(lesson.id), ordered[index + 1] ?? null);
      return;
    }

    const doneCount = lessons.filter((l) => lessonStatus(progress.get(l.id)) === 'done').length;
    const resume = nextLesson(lessons, progress);
    root.append(
      h(
        'section',
        { class: 'card' },
        h('h1', {}, 'Bài học'),
        h('p', { class: 'muted' }, `${lessons.length} bài trong ${MODULES.length} chương. Bạn đã học xong ${doneCount} bài.`),
        resume
          ? h('a', { class: 'button primary block', href: routeHash('lessons', resume.id), 'data-action': 'resume-lesson' }, `${lessonStatus(progress.get(resume.id)) === 'in-progress' ? 'Học tiếp' : 'Bắt đầu'}: ${resume.title}`)
          : h('p', {}, 'Bạn đã học xong tất cả các bài.'),
      ),
      ...MODULES.map((module, m) =>
        h(
          'section',
          { class: 'card' },
          h('h2', {}, `Chương ${m + 1}. ${MODULE_LABEL[module]}`),
          h(
            'ul',
            { class: 'history', 'data-testid': 'lesson-list' },
            ...ordered
              .filter((l) => l.module === module)
              .map((lesson) => {
                const status = lessonStatus(progress.get(lesson.id));
                return h(
                  'li',
                  {},
                  h(
                    'a',
                    { class: `history-item lesson-${status}`, href: routeHash('lessons', lesson.id) },
                    h('strong', {}, `${lesson.title} · ${STATUS_LABEL[status]}`),
                    h('span', { class: 'muted small' }, lesson.summary),
                  ),
                );
              }),
          ),
        ),
      ),
    );
  },
};
