import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { parseJsonBody } from "@/lib/parseJsonBody";
import * as z from "zod";

export const dynamic = "force-dynamic";

const updateWorkflowSchema = z.object({
  name: z.string().trim().min(1, "Name cannot be empty").optional(),
  description: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
  canvasJson: z.record(z.unknown()).optional(),
});

interface RouteParams {
  params: {
    id: string;
  };
}

export async function GET(req: Request, { params }: RouteParams) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;

    const workflow = await db.workflow.findUnique({
      where: { id },
    });

    if (!workflow) {
      return NextResponse.json({ error: "Workflow not found" }, { status: 404 });
    }

    if (workflow.userId !== session.user.id) {
      return NextResponse.json(
        { error: "Forbidden: You do not own this workflow" },
        { status: 403 }
      );
    }

    return NextResponse.json(workflow);
  } catch (error) {
    console.error(`GET /api/workflows/${params.id} error:`, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request, { params }: RouteParams) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;

    const workflow = await db.workflow.findUnique({
      where: { id },
    });

    if (!workflow) {
      return NextResponse.json({ error: "Workflow not found" }, { status: 404 });
    }

    if (workflow.userId !== session.user.id) {
      return NextResponse.json(
        { error: "Forbidden: You do not own this workflow" },
        { status: 403 }
      );
    }

    const parsed = await parseJsonBody(req);
    if (!parsed.ok) return parsed.response;

    const result = updateWorkflowSchema.safeParse(parsed.data);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message || "Invalid inputs" },
        { status: 400 }
      );
    }

    const dataToUpdate = result.data;

    const updatedWorkflow = await db.workflow.update({
      where: { id },
      data: {
        ...dataToUpdate,
        canvasJson: dataToUpdate.canvasJson ? (dataToUpdate.canvasJson as Prisma.InputJsonValue) : undefined,
      },
    });

    return NextResponse.json(updatedWorkflow);
  } catch (error) {
    console.error(`PUT /api/workflows/${params.id} error:`, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request, { params }: RouteParams) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;

    const workflow = await db.workflow.findUnique({
      where: { id },
    });

    if (!workflow) {
      return NextResponse.json({ error: "Workflow not found" }, { status: 404 });
    }

    if (workflow.userId !== session.user.id) {
      return NextResponse.json(
        { error: "Forbidden: You do not own this workflow" },
        { status: 403 }
      );
    }

    // Cleanly delete child execution runs, edges, and nodes first to prevent FK constraint failures
    await db.$transaction([
      db.nodeRun.deleteMany({
        where: { workflowRun: { workflowId: id } },
      }),
      db.workflowRun.deleteMany({
        where: { workflowId: id },
      }),
      db.workflowEdge.deleteMany({
        where: { workflowId: id },
      }),
      db.workflowNode.deleteMany({
        where: { workflowId: id },
      }),
      db.workflow.delete({
        where: { id },
      }),
    ]);

    return NextResponse.json({ message: "Workflow deleted successfully" });
  } catch (error) {
    console.error(`DELETE /api/workflows/${params.id} error:`, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
