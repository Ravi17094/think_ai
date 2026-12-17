import { getSession } from './session';
import { ApiError } from './http';
import { LmsApiError, request } from '@/lms/api';
import type {
  Lesson as LmsLesson,
  Module as LmsModule,
  PlayerData,
  Progress as LmsProgress,
} from '@/lms/types';
import type {
  Course,
  CourseModule,
  CourseSearchParams,
  CourseSearchResult,
  Enrollment,
  EnrollmentStatus,
  Lesson,
  UpdateLessonProgressInput,
} from '@/types';
import type { LearningApiClient } from './client';

/**
 * Real learner data source backed by the backend LMS API (`/api/lms/*`).
 *
 * It implements the learner-core methods of `LearningApiClient` (enrollments,
 * catalogue, course detail, lesson progress) and is layered over the base
 * client, whose forum / notifications / checkout / payments methods already
 * call the backend through `communityClient`.
 *
 * All requests carry the signed-in user's JWT; the backend scopes enrollments
 * to that account, so no user id is ever trusted from the device.
 */

/** Course rows as returned by the LMS / legacy course endpoints. */
interface LmsCourseRow {
  id: number;
  title: string;
  description?: string | null;
  category?: string | null;
  thumbnail?: string | null;
  instructorName?: string | null;
  instructorDetails?: string | null;
  modules?: LmsModule[];
}

interface LmsEnrollmentRow {
  id: number;
  enrollmentStatus: string;
  courseAccess: boolean;
  enrolledAt?: string;
  batch: { name?: string; course: LmsCourseRow };
  summary: { percentage: number; completedLessons: number; totalLessons: number };
}

const minutes = (seconds: number | null | undefined) =>
  Math.max(1, Math.round((seconds ?? 0) / 60));

const byOrder = <T extends { order?: number }>(a: T, b: T) => (a.order ?? 0) - (b.order ?? 0);

function toLesson(lesson: LmsLesson): Lesson {
  return {
    id: String(lesson.id),
    title: lesson.title,
    type: lesson.videoUrl ? 'video' : 'article',
    durationMinutes: minutes(lesson.durationSeconds),
    description: lesson.content ? lesson.content.slice(0, 280) : undefined,
    videoUrl: lesson.videoUrl ?? undefined,
  };
}

function toModule(module: LmsModule): CourseModule {
  const lessons = [...(module.lessons ?? [])].sort(byOrder).map(toLesson);
  return {
    id: String(module.id),
    title: module.title,
    description: '',
    durationMinutes: lessons.reduce((sum, l) => sum + l.durationMinutes, 0),
    lessons,
  };
}

function toCourse(row: LmsCourseRow, isEnrolled: boolean): Course {
  const modules = [...(row.modules ?? [])].sort(byOrder).map(toModule);
  return {
    id: String(row.id),
    title: row.title,
    subtitle: row.category ?? '',
    description: row.description ?? '',
    thumbnailUrl: row.thumbnail ?? '',
    level: 'beginner',
    durationMinutes: modules.reduce((sum, m) => sum + m.durationMinutes, 0),
    rating: 0,
    enrolledCount: 0,
    isEnrolled,
    instructor: {
      id: '',
      name: row.instructorName || 'Thinkz AI',
      bio: row.instructorDetails ?? '',
      avatarUrl: '',
      title: 'Instructor',
    },
    modules,
    tags: row.category ? [row.category.toLowerCase()] : [],
  };
}

function toStatus(summary: LmsEnrollmentRow['summary']): EnrollmentStatus {
  if (summary.totalLessons > 0 && summary.completedLessons >= summary.totalLessons) return 'completed';
  return summary.completedLessons > 0 ? 'in-progress' : 'not-started';
}

function toEnrollment(row: LmsEnrollmentRow): Enrollment {
  return {
    id: String(row.id),
    userId: getSession().userId,
    courseId: String(row.batch.course.id),
    course: toCourse(row.batch.course, true),
    batchName: row.batch.name ?? '',
    status: toStatus(row.summary),
    progressPercent: Math.round(row.summary.percentage ?? 0),
    completedLessons: row.summary.completedLessons,
    totalLessons: row.summary.totalLessons,
    lastAccessedAt: row.enrolledAt ?? new Date().toISOString(),
  };
}

/** LMS errors -> the app-wide ApiError so existing screens render messages. */
async function call<T>(path: string, options?: Parameters<typeof request>[1]): Promise<T> {
  try {
    return await request<T>(path, options);
  } catch (error) {
    if (error instanceof LmsApiError) {
      throw new ApiError(error.message, error.status, {
        success: false,
        data: null,
        message: error.message,
        code: error.code,
      });
    }
    throw error;
  }
}

const fetchEnrollmentRows = () => call<LmsEnrollmentRow[]>('/lms/enrollments');

async function fetchEnrollments(): Promise<Enrollment[]> {
  return (await fetchEnrollmentRows()).map(toEnrollment);
}

async function searchCourses({ query, status }: CourseSearchParams): Promise<CourseSearchResult> {
  const needle = query.trim().toLowerCase();
  const matches = (course: Course) =>
    !needle ||
    course.title.toLowerCase().includes(needle) ||
    course.description.toLowerCase().includes(needle);

  const enrollments = await fetchEnrollments();

  if (status !== 'all') {
    const courses = enrollments
      .filter((e) => e.status === status)
      .map((e) => e.course)
      .filter(matches);
    return { courses, total: courses.length };
  }

  const enrolledIds = new Set(enrollments.map((e) => e.courseId));
  const catalogue = await call<LmsCourseRow[]>('/lms/courses');
  const courses = catalogue
    .map((row) => toCourse(row, enrolledIds.has(String(row.id))))
    .filter(matches);
  return { courses, total: courses.length };
}

async function fetchPlayer(courseId: string): Promise<PlayerData> {
  return call<PlayerData>(`/lms/courses/${encodeURIComponent(courseId)}/player`);
}

async function fetchCourse(courseId: string): Promise<Course> {
  try {
    const player = await fetchPlayer(courseId);
    return toCourse(player.course as LmsCourseRow, true);
  } catch (error) {
    // Not enrolled (or access not yet unlocked): show the public course card.
    // (/courses/:id/content is staff-only behind the LMS guard; the module and
    // lesson outline unlocks with enrollment via the player above.)
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
      const outline = await call<LmsCourseRow>(`/courses/${encodeURIComponent(courseId)}`);
      return toCourse({ ...outline, modules: [] }, false);
    }
    throw error;
  }
}

async function updateLessonProgress({
  courseId,
  lessonId,
  completed,
}: UpdateLessonProgressInput): Promise<Enrollment> {
  if (completed) {
    const player = await fetchPlayer(courseId);
    const lesson = player.course.modules
      .flatMap((m) => m.lessons)
      .find((l) => String(l.id) === String(lessonId));
    if (!lesson) {
      throw new ApiError('That lesson is not part of this course.', 404, null);
    }

    const previous: LmsProgress | undefined = player.progress.find(
      (p) => String(p.lessonId) === String(lessonId)
    );

    // Completion is one-way on the server; only report unfinished lessons.
    if (!previous?.completed) {
      await call('/lms/progress/sync', {
        method: 'POST',
        body: {
          updates: [
            {
              lessonId: lesson.id,
              enrollmentId: player.enrollmentId,
              watchedSeconds: lesson.durationSeconds,
              updatedAt: new Date().toISOString(),
              baseVersion: previous ? previous.updatedAt : null,
            },
          ],
        },
      });
    }
  }

  const enrollment = (await fetchEnrollments()).find((e) => e.courseId === String(courseId));
  if (!enrollment) {
    throw new ApiError('You are not enrolled in this course.', 403, null);
  }
  return enrollment;
}

async function enrollCourse(): Promise<Enrollment> {
  // Learners cannot self-enroll: access is granted after a verified payment
  // (or by an administrator). The course screen offers Checkout for this.
  throw new ApiError('Complete checkout to enroll in this course.', 402, null);
}

/** Layers the live learner methods over a base client. */
export function createLiveLearningClient(base: LearningApiClient): LearningApiClient {
  return {
    ...base,
    fetchEnrollments,
    searchCourses,
    fetchCourse,
    enrollCourse,
    updateLessonProgress,
  };
}
