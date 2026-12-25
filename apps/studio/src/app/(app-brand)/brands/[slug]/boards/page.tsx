import { notFound } from "next/navigation";
import { BrandBoards } from "@/components/signal-v2/BrandBoards";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { changeBoard, loadBoards, requestReport } from "@/lib/agent-tools/insights/board-service";
import { appBrandPath } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

export default async function BoardsPage({params,searchParams}:{
  params:Promise<{slug:string}>;searchParams:Promise<{board?:string|string[]}>;
}){
  const {slug}=await params;
  await requireBrandSection(slug, "boards", searchParams);
  const {board}=await searchParams;
  if(Array.isArray(board))notFound();
  const state=await loadBoards(slug,board).catch(()=>notFound());
  return <BrandBoards key={state.board?.key} state={state}
    path={appBrandPath(slug,"boards")} listen={appBrandPath(slug,"knowledge")}
    change={changeBoard.bind(null,slug)} report={requestReport.bind(null,slug)}/>;
}
