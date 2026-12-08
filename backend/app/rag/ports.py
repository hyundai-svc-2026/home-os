class RagPort:
    """Integration point for a grounded, household-scoped reply."""

    def answer(
        self, household: dict, question: str, published_notice: dict | None
    ) -> dict:
        raise NotImplementedError
