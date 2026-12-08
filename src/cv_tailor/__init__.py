"""cv-rag-tailor: evidence-grounded CV tailoring with a verification gate."""
from .pipeline import rank_jobs, tailor_cv

__all__ = ["rank_jobs", "tailor_cv"]
__version__ = "0.3.0"
