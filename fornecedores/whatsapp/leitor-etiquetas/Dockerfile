FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir zxing-cpp pillow
WORKDIR /app
COPY leitor.py etiquetas.py ./
CMD ["python", "-u", "leitor.py"]
