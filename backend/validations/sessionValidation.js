const { z } = require("zod");

const sessionInputSchema = z.object({
    title: z.string().trim().min(3, "title must be at least 3 characters long"),
    description: z.string().optional(),
    startTime: z
        .string()
        .refine((value) => !Number.isNaN(Date.parse(value)), "startTime must be a valid ISO date"),
    platform: z.enum(["jitsi", "zoom"], {
        message: "platform must be one of [jitsi, zoom]"
    })
});

const validateSessionInput = (req, res, next) => {
    const body = req.body ?? {};
    const result = sessionInputSchema.safeParse(body);

    if (!result.success) {
        const issue = result.error.issues[0];
        const field = issue.path.join(".");
        const detail = field && body[field] === undefined
            ? `${field} is required`
            : issue.message;

        return res.status(400).json({
            success: false,
            message: `Validation Error: ${detail}`
        });
    }

    next();
};

module.exports = { validateSessionInput };
