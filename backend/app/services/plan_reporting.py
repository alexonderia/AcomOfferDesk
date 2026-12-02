from __future__ import annotations

from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from app.domain.plan_models import PlanTreeNode, PlanDashboardSummary, PlanRequestStats, percent


class PlanReportingService:
    def __init__(self, plans, requests):
        self._plans = plans
        self._requests = requests

    async def _summary_from_tree(
        self,
        tree: PlanTreeNode,
        *,
        period_start: date,
        period_end: date,
    ) -> PlanDashboardSummary:
        return await self._summary_from_trees([tree], period_start=period_start, period_end=period_end)


    async def _summary_from_trees(
        self,
        trees: list[PlanTreeNode],
        *,
        period_start: date,
        period_end: date,
    ) -> PlanDashboardSummary:
        if not trees:
            return PlanDashboardSummary(
                total_plan_amount=Decimal("0.00"),
                total_fact_amount=Decimal("0.00"),
                total_period_fact_amount=Decimal("0.00"),
                total_remaining_amount=Decimal("0.00"),
                total_progress_percent=Decimal("0.00"),
                total_period_progress_percent=Decimal("0.00"),
            )
        total_plan_amount = sum((tree.plan_amount for tree in trees), Decimal("0.00")).quantize(
            Decimal("0.01"),
            rounding=ROUND_HALF_UP,
        )
        total_fact_amount = sum((tree.fact_amount_subtree for tree in trees), Decimal("0.00")).quantize(
            Decimal("0.01"),
            rounding=ROUND_HALF_UP,
        )
        total_remaining_amount = sum((tree.remaining_amount for tree in trees), Decimal("0.00")).quantize(
            Decimal("0.01"),
            rounding=ROUND_HALF_UP,
        )
        total_progress_percent = percent(total_fact_amount, total_plan_amount)
        tree_plan_ids = self._collect_tree_plan_ids(trees)
        period_fact_by_plan_id = await self._plans.aggregate_closed_request_facts_by_plan_ids(
            plan_ids=tree_plan_ids,
            period_start=period_start,
            period_end=period_end,
        )
        total_period_fact_amount = sum(period_fact_by_plan_id.values(), Decimal("0.00")).quantize(
            Decimal("0.01"),
            rounding=ROUND_HALF_UP,
        )
        total_period_progress_percent = percent(total_period_fact_amount, total_plan_amount)
        return PlanDashboardSummary(
            total_plan_amount=total_plan_amount,
            total_fact_amount=total_fact_amount,
            total_period_fact_amount=total_period_fact_amount,
            total_remaining_amount=total_remaining_amount,
            total_progress_percent=total_progress_percent,
            total_period_progress_percent=total_period_progress_percent,
        )


    def _collect_tree_plan_ids(self, trees: list[PlanTreeNode]) -> list[int]:
        plan_ids: set[int] = set()
        stack = list(trees)
        while stack:
            node = stack.pop()
            plan_ids.add(node.plan_id)
            stack.extend(node.children)
        return list(plan_ids)


    def _collect_tree_owner_ids(self, trees: list[PlanTreeNode]) -> list[str]:
        owner_ids: set[str] = set()
        stack = list(trees)
        while stack:
            node = stack.pop()
            owner_ids.add(node.user_id)
            stack.extend(node.children)
        return list(owner_ids)


    async def _request_stats_from_trees(
        self,
        *,
        trees: list[PlanTreeNode],
        period_start: date,
        period_end: date,
        total_scope_to_tree_plan_ids: bool = False,
        total_plan_ids: list[int] | None = None,
        distributed_plan_ids: list[int] | None = None,
        total_owner_ids: list[str] | None = None,
        distributed_owner_ids: list[str] | None = None,
    ) -> PlanRequestStats:
        if not trees:
            return PlanRequestStats(
                total_requests=0,
                distributed_requests=0,
                unallocated_requests=0,
                request_fact_amount=Decimal("0.00"),
                unallocated_amount=Decimal("0.00"),
                completion_percent=Decimal("0.00"),
            )
        plan_ids = total_plan_ids or self._collect_tree_plan_ids(trees)
        effective_distributed_plan_ids = distributed_plan_ids if distributed_plan_ids is not None else plan_ids
        owner_ids: set[str] = set()
        stack = list(trees)
        while stack:
            node = stack.pop()
            owner_ids.add(node.user_id)
            stack.extend(node.children)
        aggregated = await self._requests.aggregate_plan_request_stats(
            owner_ids=list(owner_ids),
            total_plan_ids=plan_ids,
            distributed_plan_ids=effective_distributed_plan_ids,
            total_scope_to_plan_ids=total_scope_to_tree_plan_ids,
            total_owner_ids=total_owner_ids,
            distributed_owner_ids=distributed_owner_ids,
            period_start=period_start,
            period_end=period_end,
        )
        plan_total = sum((tree.plan_amount for tree in trees), Decimal("0.00"))
        completion_percent = percent(aggregated.request_fact_amount, plan_total)
        return PlanRequestStats(
            total_requests=aggregated.total_requests,
            distributed_requests=aggregated.distributed_requests,
            unallocated_requests=aggregated.unallocated_requests,
            request_fact_amount=aggregated.request_fact_amount,
            unallocated_amount=aggregated.unallocated_amount,
            completion_percent=completion_percent,
        )
