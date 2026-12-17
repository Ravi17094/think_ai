/*
 * Creates a local test Admin and test Student (Learner) that can log in on the
 * web frontend and the mobile app, plus a small demo course the student is
 * enrolled in.
 *
 *   node scripts/seed-test-accounts.js                    # create (idempotent)
 *   node scripts/seed-test-accounts.js --reset-passwords  # rotate test passwords
 *
 * Passwords: SEED_ADMIN_PASSWORD / SEED_STUDENT_PASSWORD if set, otherwise
 * strong random ones. They are bcrypt-hashed in the DB and printed ONCE here;
 * nothing is written to disk.
 *
 * Safety: refuses NODE_ENV=production and any non-local DATABASE_URL unless
 * --allow-remote is passed. Existing passwords are never changed without
 * --reset-passwords.
 */
require("dotenv").config({ quiet: true });

const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");

const args = new Set(process.argv.slice(2));
const RESET = args.has("--reset-passwords");
const ALLOW_REMOTE = args.has("--allow-remote");

const ACCOUNTS = [
    { key: "admin", email: "admin.test@thinkz.local", name: "Test Admin", role: "Admin", envPassword: "SEED_ADMIN_PASSWORD" },
    { key: "student", email: "student.test@thinkz.local", name: "Test Student", role: "Learner", envPassword: "SEED_STUDENT_PASSWORD" },
];

const DEMO_COURSE_TITLE = "Demo: Getting started with Thinkz AI";

function assertSafeTarget() {
    if (process.env.NODE_ENV === "production") {
        throw new Error("Refusing to seed test accounts with NODE_ENV=production.");
    }
    let host;
    try {
        host = new URL(process.env.DATABASE_URL).hostname;
    } catch {
        throw new Error("DATABASE_URL is missing or invalid in backend/.env.");
    }
    const local = ["localhost", "127.0.0.1", "::1", "postgres", "db"].includes(host);
    if (!local && !ALLOW_REMOTE) {
        throw new Error(`DATABASE_URL points at "${host}", not a local database. Re-run with --allow-remote if this is intended.`);
    }
    return host;
}

// 16 chars from a URL-safe alphabet plus a guaranteed digit/upper/lower/symbol.
function generatePassword() {
    const core = crypto.randomBytes(12).toString("base64url");
    return `Tz${core}9!`;
}

async function upsertAccount(prisma, account) {
    const existing = await prisma.user.findUnique({ where: { email: account.email } });
    const chosen = process.env[account.envPassword] || generatePassword();

    if (existing && !RESET) {
        if (existing.role !== account.role) {
            await prisma.user.update({ where: { id: existing.id }, data: { role: account.role } });
        }
        return { ...account, id: existing.id, password: null, status: "already existed (password unchanged; use --reset-passwords to rotate)" };
    }

    const password = await bcrypt.hash(chosen, 12);
    const user = existing
        ? await prisma.user.update({ where: { id: existing.id }, data: { password, role: account.role, name: account.name } })
        : await prisma.user.create({ data: { email: account.email, name: account.name, role: account.role, password } });

    return { ...account, id: user.id, password: chosen, status: existing ? "password reset" : "created" };
}

async function ensureDemoEnrollment(prisma, student) {
    return prisma.$transaction(async (tx) => {
        let course = await tx.course.findFirst({ where: { title: DEMO_COURSE_TITLE } });
        if (!course) {
            course = await tx.course.create({
                data: {
                    title: DEMO_COURSE_TITLE,
                    description: "A short demo course for verifying login, enrollments and lesson progress on web and mobile.",
                    category: "Onboarding",
                    price: 0,
                    duration: "10 minutes",
                    instructorName: "Thinkz AI Team",
                    status: "ACTIVE",
                },
            });
            const module = await tx.module.create({
                data: { title: "Welcome", description: "Platform basics", courseId: course.id, order: 1 },
            });
            await tx.lesson.createMany({
                data: [
                    {
                        title: "Welcome to Thinkz AI",
                        content: "This lesson introduces the learning workspace. Mark it complete to see progress update.",
                        duration: "1 min", durationSeconds: 60, completionThreshold: 90, order: 1, moduleId: module.id,
                    },
                    {
                        title: "Tracking your progress",
                        content: "Your progress syncs between the web and mobile apps.",
                        duration: "2 min", durationSeconds: 120, completionThreshold: 90, order: 2, moduleId: module.id,
                    },
                ],
            });
        }

        let batch = await tx.batch.findFirst({ where: { courseId: course.id } });
        if (!batch) {
            const start = new Date();
            const end = new Date(start.getTime() + 180 * 24 * 60 * 60 * 1000);
            batch = await tx.batch.create({
                data: {
                    name: "Demo batch",
                    courseId: course.id,
                    instructorName: "Thinkz AI Team",
                    capacity: 100,
                    startDate: start,
                    endDate: end,
                    status: "ACTIVE",
                },
            });
        }

        const existing = await tx.enrollment.findFirst({
            where: { studentEmail: { equals: student.email, mode: "insensitive" }, batchId: batch.id },
        });
        if (!existing) {
            await tx.enrollment.create({
                data: {
                    studentName: student.name,
                    studentEmail: student.email,
                    batchId: batch.id,
                    enrollmentStatus: "ENROLLED",
                    courseAccess: true,
                },
            });
        }
        return { course, batch, created: !existing };
    });
}

async function main() {
    const host = assertSafeTarget();
    const prisma = new PrismaClient();
    try {
        const results = [];
        for (const account of ACCOUNTS) results.push(await upsertAccount(prisma, account));
        const student = results.find((r) => r.key === "student");
        const demo = await ensureDemoEnrollment(prisma, student);

        console.log(`\nTest accounts on database host "${host}":\n`);
        for (const r of results) {
            console.log(`  ${r.role.padEnd(8)} ${r.email}`);
            console.log(`           password: ${r.password ?? "(unchanged)"}   [${r.status}]`);
        }
        console.log(`\n  Demo course #${demo.course.id} "${demo.course.title}" -> student ${demo.created ? "enrolled" : "already enrolled"}.`);
        console.log("\nPasswords are shown only now and are not stored anywhere in plain text.\n");
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((error) => {
    console.error(`Seeding failed: ${error.message}`);
    process.exitCode = 1;
});
