import jwt from "jsonwebtoken";
import crypto from "crypto";

export const generateToken = (id) => {
    const token = jwt.sign({id}, process.env.JWT_SECRET_KEY, {expiresIn: process.env.ACCESS_TOKEN_EXPIRY||"15m"});
    return token;
}

//jwtid makes every refresh token unique, even within the same second
export const generateRefreshToken = (id) => {
    const token = jwt.sign({id}, process.env.JWT_REFRESH_SECRET_KEY, {expiresIn: process.env.REFRESH_TOKEN_EXPIRY||"7d", jwtid: crypto.randomUUID()});
    return token;
}
