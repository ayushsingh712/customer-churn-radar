from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import os

os.environ["CUDA_VISIBLE_DEVICES"] = "-1"
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "2"

import tensorflow as tf
import tensorflow as tf
import joblib
import pandas as pd
import numpy as np
from pathlib import Path


app = Flask(__name__, static_folder="../frontend", static_url_path="")
CORS(app)

# --------------------------------------------------
# Paths
# --------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = BASE_DIR.parent / "frontend"

MODEL_PATH = BASE_DIR / "customer_churn_ann.keras"
SCALER_PATH = BASE_DIR / "scaler.pkl"
FEATURE_COLUMNS_PATH = BASE_DIR / "feature_columns.pkl"


# --------------------------------------------------
# Load trained model and preprocessing objects
# --------------------------------------------------

model = tf.keras.models.load_model(MODEL_PATH)
scaler = joblib.load(SCALER_PATH)
feature_columns = joblib.load(FEATURE_COLUMNS_PATH)

THRESHOLD = 0.6


# --------------------------------------------------
# Frontend
# --------------------------------------------------

@app.route("/")
def home():
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.route("/<path:filename>")
def frontend_files(filename):
    return send_from_directory(FRONTEND_DIR, filename)


# --------------------------------------------------
# Prediction API
# --------------------------------------------------

@app.route("/predict", methods=["POST"])
def predict():

    try:
        data = request.get_json()

        if not data:
            return jsonify({
                "error": "No input data received"
            }), 400

        # Convert received JSON into DataFrame
        input_df = pd.DataFrame([data])

        # Convert categorical variables into dummy variables
        input_df = pd.get_dummies(
            input_df,
            columns=input_df.select_dtypes(
                include=["object"]
            ).columns,
            drop_first=True
        )

        # Make sure all 31 training columns exist
        input_df = input_df.reindex(
            columns=feature_columns,
            fill_value=0
        )

        # Scale using the SAME scaler used during training
        input_scaled = scaler.transform(input_df)

        print("INPUT TO MODEL: ",input_scaled)

        # ANN prediction
       # ANN prediction
        prediction_output = model(input_scaled, training=False)
        probability = float(prediction_output.numpy().reshape(-1)[0])

        print("PREDICTED PROBABILITY:", probability)
        print("PREDICTED PROBABILITY:",probability)

        prediction = int(probability >= THRESHOLD)

        # Risk level
        if probability < 0.4:
            risk_level = "Low"
        elif probability < 0.7:
            risk_level = "Medium"
        else:
            risk_level = "High"

        return jsonify({
            "probability": probability,
            "prediction": prediction,
            "risk_level": risk_level
        })

    except Exception as e:

        print("Prediction error:", e)

        return jsonify({
            "error": str(e)
        }), 400


# --------------------------------------------------
# Run locally
# --------------------------------------------------

if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=5001,
        debug=True
    )